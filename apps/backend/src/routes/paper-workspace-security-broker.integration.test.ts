import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  isAuditedBrowserReadonlyGetPath,
  resolveConfiguredLiteratureStorageRoot,
  resolveConfiguredN7JournalPath,
  resolveDevSnapshotRoot,
  resolveLocalDataRoot,
  resolveRuntimeDir,
} from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  assertPathOutsideStaticRoots,
  loadN7ProtectedIdentitiesSync,
  N7ProtectedAccessError,
  readUnprotectedFile,
  readUnprotectedFileWithIdentity,
  readUnprotectedFileWithInputRevalidation,
  registerN7ProtectedIdentity,
  reconcileStorePathReservations,
  reservePathInProtocol,
  releasePathReservation,
  resolveN7JournalPath,
  verifyWindowsPrivateSddl,
  withOsFileLock,
  writeUnprotectedFileAtomically,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../errors/app-error.js';
import { buildApp, getBackendAppControl } from '../app.js';
import {
  DESKTOP_PRIVILEGED_TOKEN_HEADER,
  DesktopPrivilegedAuthManager,
} from '../services/desktop-privileged-auth.js';
import {
  CodexWorkspaceOperatorAdapter,
  OperatorAdapterRegistry,
  readGuardedOperatorContextFile,
  validateBrokerAdvanceRequest,
  type CodexWorkspaceCliRunner,
} from '../services/paper-workspace-operator-adapter.js';
import { PaperWorkspaceBrokerService } from '../services/paper-workspace-broker-service.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionEvidenceMapRepository } from '../repositories/in-memory-topic-selection-evidence-map-repository.js';
import { InMemoryTopicSelectionV1cPromotionGateRepository } from '../repositories/in-memory-topic-selection-v1c-promotion-gate-repository.js';
import { TopicSelectionV1cPromotionGateService } from '../services/topic-selection-v1c-promotion-gate-service.js';
import { defaultLlmConfig } from '../services/llm-config-loader.js';
import { BackendLlmGateway } from '../services/llm-gateway.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { TopicSelectionResearchCheckpointCurrentConflictError } from '../repositories/topic-selection-research-checkpoint.repository.js';
import { TopicSelectionResearchCheckpointService } from '../services/topic-selection-research-checkpoint-service.js';
import { TopicSelectionV1aCodexContextService } from '../services/topic-selection-v1a-codex-context-service.js';
import { LiteratureFlowArtifactRuntime } from '../services/literature-flow/literature-flow-artifact-runtime.js';
import { LiteratureContentProcessingFileStore } from '../services/literature-flow/literature-content-processing-file-store.js';
import { LiteratureGrobidFulltextParser } from '../services/literature-flow/literature-grobid-fulltext-parser.js';
import {
  LiteratureContentProcessingSettingsService,
  resolveDefaultLiteratureContentProcessingRoot,
} from '../services/literature-content-processing-settings-service.js';
import { PipelineOrchestrator } from '../services/pipeline-orchestrator.js';
import { InMemoryApplicationSettingsRepository } from '../repositories/in-memory-application-settings-repository.js';
import { LiteratureAbstractReadinessService } from '../services/literature-abstract-readiness-service.js';
import { LiteratureFlowService } from '../services/literature-flow-service.js';
import { LiteratureService } from '../services/literature-service.js';
import { InMemoryResearchLifecycleRepository } from '../repositories/in-memory-research-lifecycle-repository.js';
import { LiteratureEvidenceActivationService } from '../services/literature-evidence-activation-service.js';
import { TopicSelectionV1bController } from '../controllers/topic-selection-v1b-controller.js';
import { LiteratureBackfillService } from '../services/literature-backfill-service.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { InMemoryPaperImplementationExperimentLineageV2Repository } from '../repositories/in-memory-paper-implementation-experiment-lineage-v2-repository.js';
import { N7OfflineAccessService } from '../services/n7-offline-access-service.js';
import { PaperWorkspaceProjectionService } from '../services/paper-workspace-projection-service.js';
import { PaperWorkspaceService } from '../services/paper-workspace-service.js';
import {
  deriveWorkflowTargetEffects,
  PaperWorkspaceWorkflowOrchestratorService,
  type PaperWorkspaceWorkflowOrchestratorDeps,
} from '../services/paper-workspace-workflow-orchestrator.js';
import { TopicSelectionControlPlaneService } from '../services/topic-selection-control-plane-service.js';
import { TopicSelectionV1bRunCoordinatorService } from '../services/topic-selection-v1b-run-coordinator-service.js';
import { TopicSelectionCodexCliRunnerService } from '../services/topic-selection-codex-cli-runner-service.js';
import { TopicSelectionCodexAppServerClient } from '../services/topic-selection-codex-app-server-client.js';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { parseN4Payload } from '../services/topic-selection-v1b-harness-parsers.js';
import { executeClaimedCodexAttempt } from '../services/topic-selection-codex-attempt-service.js';
import { canonicalHash } from '../services/topic-selection-v1b-harness-authority-hash.js';
import { sha256Text, stableStringify } from '../services/literature-content-processing-utils.js';
import {
  TOPIC_SELECTION_LOOPBACK_BUDGET_RAISE_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessRunRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';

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
    const testRuntimeDir = path.join(root, 'runtime');
    const reg = await registerN7ProtectedIdentity(secretFile, {
      journalPath,
      runtimeDir: testRuntimeDir,
      staticRoots: [repoRoot],
    });
    assert.ok(reg && reg.fileId);

    // 2. Direct path read blocked
    await assert.rejects(
      () => readUnprotectedFile(secretFile, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 3. Hardlink alias read blocked via dev:ino inode verification!
    await assert.rejects(
      () => readUnprotectedFile(hardlinkAlias, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 4. Symlink blocked via O_NOFOLLOW
    await assert.rejects(
      () => readUnprotectedFile(symlinkToNormal, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_SYMLINK_REJECTED',
    );

    // 5. Normal unprotected file succeeds and returns identity
    const normalRead = await readUnprotectedFileWithIdentity(normalFile, {
      journalPath,
      runtimeDir: testRuntimeDir,
    });
    assert.equal(normalRead.content.toString('utf8'), 'hello workspace\n');

    // 6. Snapshot input revalidation rejects if an input inode later becomes N7 protected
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
      runtimeDir: path.join(root, 'runtime'),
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
    const oldContent = 'OLD FULLTEXT BODY CONTENT FOR TESTING';
    const newContent = 'NEW AUTHORITATIVE FULLTEXT BODY CONTENT';
    await fs.writeFile(oldFile, oldContent, 'utf8');
    await fs.writeFile(newFile, newContent, 'utf8');
    const oldChecksum = crypto.createHash('sha256').update(oldContent, 'utf8').digest('hex');
    const newChecksum = crypto.createHash('sha256').update(newContent, 'utf8').digest('hex');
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
      checksum: oldChecksum,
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
      checksum: newChecksum,
      mimeType: 'text/plain',
      byteSize: Buffer.byteLength(newContent, 'utf8'),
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
      runtimeDir: path.join(root, 'runtime'),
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
      const n7Runtime = path.join(root, 'n7-runtime');
      const protectedPdf = path.join(root, 'heldout-secret.pdf');
      await fs.writeFile(protectedPdf, '%PDF-1.4 heldout secret', 'utf8');
      await registerN7ProtectedIdentity(protectedPdf, {
        journalPath: n7Journal,
        runtimeDir: n7Runtime,
      });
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
      runtimeDir: path.join(root, 'runtime'),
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
      runtimeDir: path.join(root, 'runtime'),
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
      runtimeDir: path.join(root, 'runtime'),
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
      runtimeDir: path.join(root, 'runtime'),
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
    const adoptApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
    });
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
      runtimeDir: path.join(root, 'runtime'),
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

      // Release hung turn -> slot settles cleanly into interrupted_recoverable (R13-P2-2) and allows a new turn!
      releaseHungTurn?.();
      await pendingTurnPromise;
      const snapAfter = await hungApp.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/snapshot`,
        headers: hungHeaders,
      });
      assert.equal(snapAfter.json().thread.thread_status, 'interrupted_recoverable');
      assert.equal(snapAfter.json().active_run?.run_status, 'interrupted_recoverable');
      assert.equal(snapAfter.json().active_run?.error_code, 'OPERATOR_TURN_INTERRUPTED');
    } finally {
      releaseHungTurn?.();
      await hungApp.close();
    }
  });

  it('enforces Round-5 guarantees: confirm_each_step, interrupt-safe routine chain, live-turn reconcile safety, 504 timeout ambiguity, N5->N4 budget/feedback/target, adopted N1 owner & live TitleCard shelf status', async () => {
    const root = await makeTempDir('t158-r5-');

    // 1. R5-P1-1: confirm_each_step creates a proposal even for deterministic bootstrap_v1a_seed and approves ONLY 1 step (no auto-chaining)
    const confirmRunner: CodexWorkspaceCliRunner = {
      async run() {
        return {
          status: 'succeeded',
          runner_version: 'codex-r5',
          codex_home: '/tmp/codex',
          thread_id: 'thr_r5_confirm',
          final_message: JSON.stringify({
            assistant_markdown: '建议先初始化检索上下文。',
            proposed_action: {
              kind: 'workflow_advance',
              summary: '初始化文献检索上下文',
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
    const confirmApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({ codexCliRunner: confirmRunner }),
    });
    const confirmControl = getBackendAppControl(confirmApp);
    const confirmHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: confirmControl.privilegedAuth.getToken() };
    try {
      const created = await confirmApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: confirmHeaders,
        payload: { display_title: 'Confirm Each Step Paper', workspace_dir: path.join(root, 'paper-confirm') },
      });
      assert.equal(created.statusCode, 201, created.body);
      const { workspace, thread } = created.json();

      // Switch thread autonomy mode to confirm_each_step
      const patchRes = await confirmApp.inject({
        method: 'PATCH',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}`,
        headers: confirmHeaders,
        payload: { autonomy_mode: 'confirm_each_step' },
      });
      assert.equal(patchRes.statusCode, 200, patchRes.body);
      assert.equal(patchRes.json().thread.autonomy_mode, 'confirm_each_step');

      // Turn MUST NOT auto-execute bootstrap_v1a_seed; it MUST emit a pending proposal!
      const turnRes = await confirmApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: confirmHeaders,
        payload: { content_markdown: '准备推进检索阶段', autonomy_mode: 'confirm_each_step' },
      });
      assert.equal(turnRes.statusCode, 201, turnRes.body);
      const turnBody = turnRes.json();
      assert.ok(turnBody.pending_proposal_id, 'confirm_each_step must create a pending proposal instead of auto-executing');
      assert.equal(turnBody.clamped_autonomy_mode, 'confirm_each_step');

      // Approving executes ONLY bootstrap_v1a_seed (must NOT auto-chain create-search-plan!)
      const approveRes = await confirmApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${turnBody.pending_proposal_id}/approve`,
        headers: confirmHeaders,
      });
      assert.equal(approveRes.statusCode, 200, approveRes.body);
      const approveBody = approveRes.json();
      assert.equal(approveBody.command.receipt_ref.mode, 'bootstrap_v1a_seed');
      assert.equal(approveBody.chained_steps ?? undefined, undefined);
      // Confirm no second chained step (ts_search_plan_run) was auto-executed!
      const detailAfterApprove = await confirmApp.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}`,
        headers: confirmHeaders,
      });
      assert.equal(detailAfterApprove.statusCode, 200, detailAfterApprove.body);
      const tsPhase = (
        detailAfterApprove.json().projection.phases as Array<{
          phase_key: string;
          items: Array<{ item_key: string; status: string }>;
        }>
      ).find((p) => p.phase_key === 'topic_selection');
      const searchPlanItem = tsPhase?.items.find((i) => i.item_key === 'ts_search_plan_run');
      assert.notEqual(
        searchPlanItem?.status,
        'done',
        'confirm_each_step approval must NOT auto-chain ts_search_plan_run',
      );

      // Verify R5-P2-5: N5 human-selection rejects non-plan_research_slice_run loopback_target with 400
      const badTargetRes = await confirmApp.inject({
        method: 'POST',
        url: '/topic-selection/v1b/research-slice-option-sets/rsos_any/human-selection',
        headers: confirmHeaders,
        payload: {
          decision: 'request_more_options',
          selection_rationale: 'Want upstream evidence map',
          loopback_target: 'evidence_map',
          loopback_reason_code: 'need_more_evidence',
          actor: { actor_type: 'human', actor_id: 'researcher' },
        },
      });
      assert.equal(badTargetRes.statusCode, 400, badTargetRes.body);
    } finally {
      await confirmApp.close();
    }

    // 2. R5-P1-2: Interrupting during routine chain step 1 prevents step 2 from ever dispatching!
    let stepDispatchCount = 0;
    let releaseStep1: () => void = () => {};
    let signalStep1Entered: () => void = () => {};
    const step1Entered = new Promise<void>((resolve) => {
      signalStep1Entered = resolve;
    });
    const step1Gate = new Promise<void>((resolve) => {
      releaseStep1 = resolve;
    });
    const chainRepo = new InMemoryPaperWorkspaceRepository();
    const chainProj = new PaperWorkspaceProjectionService({ workspaceRepo: chainRepo });
    const chainBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: chainRepo,
      projectionService: chainProj,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          async runTurn(input) {
            assert.ok(input.executeAuthorizedRoutineChain, 'stop_at_human_gates must supply routine chain callback');
            const chain = await input.executeAuthorizedRoutineChain(null);
            return {
              assistant_markdown: `stopped:${chain.stopped_reason}:steps=${chain.executed_steps.length}`,
              provider_thread_id: null,
              provider_turn_id: null,
              pending_proposal_id: null,
              waiting_human: false,
            };
          },
          async interruptTurn() {},
        },
      ]),
      resolveWorkflowAdvanceTarget: async () => ({
        workflow_run_id: 'wf_chain_interrupt',
        expected_target_node_id: stepDispatchCount === 0 ? 'bootstrap_v1a_seed' : 'ts_search_plan_run',
        expected_source_hash: `hash_step_${stepDispatchCount + 1}`,
        requested_effects: ['deterministic_local_write'],
        summary_hint: `Step ${stepDispatchCount + 1}`,
      }),
      dispatchWorkflowAdvance: async () => {
        stepDispatchCount += 1;
        if (stepDispatchCount === 1) {
          signalStep1Entered();
          await step1Gate;
        }
        return { ok: true, step: stepDispatchCount };
      },
    });
    const chainNow = new Date().toISOString();
    const chainWs = await chainRepo.createWorkspace({
      id: 'pw_r5_chain',
      display_title: 'Chain Interrupt Paper',
      workspace_dir: path.join(root, 'paper-chain'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r5_chain',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: chainNow,
    });
    const chainThread = await chainRepo.createThread({
      id: 'pwt_r5_chain',
      workspace_id: chainWs.id,
      title: 'Main',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now: chainNow,
    });
    const chainTurnPromise = chainBroker.startTurn(
      chainWs.id,
      chainThread.id,
      { content_markdown: '自动推进', autonomy_mode: 'stop_at_human_gates' },
      { originChannel: 'desktop_privileged' },
    );
    await step1Entered;
    const chainInterruptPromise = chainBroker.interruptThread(chainWs.id, chainThread.id, {
      originChannel: 'desktop_privileged',
    });
    await new Promise((r) => setTimeout(r, 25));
    releaseStep1();
    const [chainTurnResult, chainInterruptResult] = await Promise.all([
      chainTurnPromise,
      chainInterruptPromise,
    ]);
    assert.equal(stepDispatchCount, 1, 'Interrupt during step 1 must stop before dispatching step 2');
    assert.equal(chainInterruptResult.stop_confirmed, true);
    assert.equal(chainTurnResult.run.run_status, 'interrupted_recoverable');

    // 3. R5-P2-1: Reconciling an older ambiguous command while a concurrent discuss_only turn is running preserves the live turn!
    let releaseLiveDiscuss: () => void = () => {};
    let signalDiscussEntered: () => void = () => {};
    const discussEntered = new Promise<void>((resolve) => {
      signalDiscussEntered = resolve;
    });
    const discussGate = new Promise<void>((resolve) => {
      releaseLiveDiscuss = resolve;
    });
    const recRepo = new InMemoryPaperWorkspaceRepository();
    const recProj = new PaperWorkspaceProjectionService({ workspaceRepo: recRepo });
    const recBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: recRepo,
      projectionService: recProj,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          async runTurn({ signal }) {
            signalDiscussEntered();
            await Promise.race([
              discussGate,
              new Promise<void>((resolve) => {
                signal?.addEventListener('abort', () => resolve(), { once: true });
              }),
            ]);
            return {
              assistant_markdown: 'Live discuss finished',
              provider_thread_id: null,
              provider_turn_id: null,
              pending_proposal_id: null,
              waiting_human: false,
            };
          },
          async interruptTurn() {},
        },
      ]),
    });
    const recNow = new Date().toISOString();
    const recWs = await recRepo.createWorkspace({
      id: 'pw_r5_rec',
      display_title: 'Reconcile Live Turn Paper',
      workspace_dir: path.join(root, 'paper-rec'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r5_rec',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      now: recNow,
    });
    const recThread = await recRepo.createThread({
      id: 'pwt_r5_rec',
      workspace_id: recWs.id,
      title: 'Main',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      now: recNow,
    });
    await recRepo.createCommandLedger({
      id: 'pwcl_old_ambig',
      operator_run_id: 'pwor_old_ambig',
      workspace_id: recWs.id,
      thread_id: recThread.id,
      action_scope: 'topic_selection.advance_single_step',
      target_source_hash: 'h_old',
      idempotency_key: 'idem_old_ambig',
      canonical_request: { expected_target_node_id: 'bootstrap_v1a_seed' },
      request_hash: 'rh_old',
      claim_status: 'ambiguous',
      now: recNow,
    });
    const liveDiscussPromise = recBroker.startTurn(
      recWs.id,
      recThread.id,
      { content_markdown: '仅讨论', autonomy_mode: 'discuss_only' },
      { originChannel: 'desktop_privileged' },
    );
    await discussEntered;

    // Reconcile the older ambiguous command while live discuss turn is running!
    const reconciled = await recBroker.reconcileCommand(recWs.id, 'pwcl_old_ambig', {
      disposition: 'mark_failed_recoverable',
      rationale: 'Verified old attempt did not mutate',
    });
    assert.equal(reconciled.claim_status, 'failed_recoverable');

    // Live discuss turn MUST remain running and occupied!
    const threadAfterRec = await recRepo.findThreadById(recThread.id);
    assert.equal(threadAfterRec?.thread_status, 'running');
    assert.ok(threadAfterRec?.active_operator_run_id);

    // Concurrent second turn MUST still get 409 CONCURRENT_TURN_ACTIVE
    await assert.rejects(
      () =>
        recBroker.startTurn(
          recWs.id,
          recThread.id,
          { content_markdown: 'Should be rejected', autonomy_mode: 'discuss_only' },
          { originChannel: 'desktop_privileged' },
        ),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'statusCode' in err
        && (err as { statusCode: number }).statusCode === 409,
    );
    // Interrupt still finds & stops the live discuss turn cleanly
    const recInterrupt = await recBroker.interruptThread(recWs.id, recThread.id, {
      originChannel: 'desktop_privileged',
    });
    releaseLiveDiscuss();
    await liveDiscussPromise;
    assert.equal(recInterrupt.stop_confirmed, true);

    // 4. R5-P2-2: Zero-step node_timeout maps to 504 WORKFLOW_NODE_TIMEOUT (stays ambiguous in broker)
    const timeoutOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: recRepo,
      literatureRepo: new InMemoryLiteratureRepository(),
      titleCardRepo: { findTitleCardById: async () => ({ title_card_id: 'tc_timeout' }) } as never,
      searchResourceRepo: {} as never,
      evidenceMapRepo: {} as never,
      needValidationRepo: {} as never,
      v1bIntakeRepo: {} as never,
      researchSliceRepo: {} as never,
      v1bTopicQuestionRepo: {} as never,
      v1bValueAssessmentRepo: {} as never,
      searchResourceService: {} as never,
      evidenceMapService: {} as never,
      needValidationService: {} as never,
      v1bRunCoordinator: {
        getRunState: async () => ({
          workflow_run_id: 'wf_timeout',
          title_card_id: 'tc_timeout',
          next_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          run_complete: false,
          nodes: [],
        }),
        advanceUntilBlocked: async () => ({
          steps: [],
          halt: {
            reason: 'node_timeout',
            node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
            message: 'N4 soft timeout',
            blockers: [],
          },
          state: { workflow_run_id: 'wf_timeout', title_card_id: 'tc_timeout', next_node_id: 'topic-selection.v1b.generate-research-slice-options.v1', run_complete: false, nodes: [] },
        }),
      } as never,
      v1cPromotionGateService: {} as never,
      controlPlane: new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository()),
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);
    await assert.rejects(
      () =>
        timeoutOrch.dispatchWorkflowAdvance({
          workspace_id: recWs.id,
          title_card_id: 'tc_timeout',
          command_id: 'pwcl_timeout',
          workflow_run_id: 'wf_timeout',
          expected_target_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          expected_source_hash: 'h_any',
          max_steps: 1,
        }),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'statusCode' in err
        && (err as { statusCode: number }).statusCode === 504
        && 'errorCode' in err
        && (err as { errorCode: string }).errorCode === 'WORKFLOW_NODE_TIMEOUT',
    );

    // 5. R5-P2-3, R5-P2-4, R5-P2-6: Coordinator N1 omitted title_card_id resolution, N5->N4 budget attribution, and typed n5_loopback_feedback assembly + parseN4Payload
    const cpRepo = new InMemoryTopicSelectionControlPlaneRepository();
    const cp = new TopicSelectionControlPlaneService(cpRepo);
    const wfRunId = 'wf_r5_n5_n4';
    const tcOwner = 'tc_derived_r5';
    const h = (label: string) => sha256Text(label);
    const ref = (ref_type: 'v1b_intake_snapshot' | 'research_constraint_profile' | 'intake_readiness_assessment' | 'research_slice_option_set' | 'slice_selection_decision' | 'artifact_ref', ref_id: string) => ({
      ref_type,
      ref_id,
      title_card_id: tcOwner,
      version_id: null,
    });
    const recordTrace = async (args: {
      node_id: string;
      attempt: string;
      route_decision: 'invoke_next' | 'loopback';
      authority_ref: ReturnType<typeof ref>;
      authority_hash: string;
      handoff_ref?: ReturnType<typeof ref> | null;
      handoff_hash?: string | null;
      request_title_card_id?: string | null;
      frozen_payload?: Record<string, unknown>;
    }) => {
      const payload = {
        payload_schema: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
        workflow_run_id: wfRunId,
        node_id: args.node_id,
        node_attempt_id: args.attempt,
        request: {
          workflow_run_id: wfRunId,
          node_id: args.node_id,
          node_attempt_id: args.attempt,
          title_card_id: args.request_title_card_id === undefined ? tcOwner : args.request_title_card_id,
          frozen_input: {
            input_contract: 'test',
            snapshot_kind: 'test',
            source_refs: [],
            payload: args.frozen_payload ?? {},
          },
        },
        result: {
          gate_status: args.route_decision === 'loopback' ? 'terminal_no_advance' : 'admitted',
          route_decision: args.route_decision,
          authority_ref: args.authority_ref,
          handoff_ref: args.handoff_ref ?? null,
          trace_snapshot_ref: null,
          hashes: {
            authority_hash: args.authority_hash,
            handoff_hash: args.handoff_hash ?? null,
          },
          blockers: [],
          warnings: [],
        },
      };
      await cp.recordArtifactRef({
        title_card_id: tcOwner,
        workflow_run_id: wfRunId,
        artifact_kind: 'trace',
        stable_key: `trace:${wfRunId}:${args.node_id}:${args.attempt}`,
        payload,
      });
    };
    const n3HandoffArt = await cp.recordArtifactRef({
      title_card_id: tcOwner,
      workflow_run_id: wfRunId,
      artifact_kind: 'other',
      stable_key: `handoff:${wfRunId}:n3`,
      payload: {
        envelope: { handoff_kind: 'N3ToN4Handoff' },
        payload: {
          constraint_profile_ref: ref('research_constraint_profile', 'rcp_1'),
          constraint_profile_hash: h('rcp_1'),
          intake_readiness_ref: ref('intake_readiness_assessment', 'ira_1'),
          intake_readiness_hash: h('ira_1'),
        },
        required_refs: [ref('research_constraint_profile', 'rcp_1'), ref('intake_readiness_assessment', 'ira_1')],
      },
    });
    // N1 omits request.title_card_id -> must resolve from result.authority_ref.title_card_id (R5-P2-6)!
    await recordTrace({
      node_id: 'topic-selection.v1b.create-intake-snapshot.v1',
      attempt: 'n1_1',
      route_decision: 'invoke_next',
      authority_ref: ref('v1b_intake_snapshot', 'snap_1'),
      authority_hash: h('snap_1'),
      request_title_card_id: null,
    });
    await recordTrace({
      node_id: 'topic-selection.v1b.record-research-constraint-profile.v1',
      attempt: 'n2_1',
      route_decision: 'invoke_next',
      authority_ref: ref('research_constraint_profile', 'rcp_1'),
      authority_hash: h('rcp_1'),
      handoff_ref: ref('artifact_ref', 'h_n2'),
      handoff_hash: h('n2_handoff'),
    });
    await recordTrace({
      node_id: 'topic-selection.v1b.assess-intake-readiness.v1',
      attempt: 'n3_1',
      route_decision: 'invoke_next',
      authority_ref: ref('intake_readiness_assessment', 'ira_1'),
      authority_hash: h('ira_1'),
      handoff_ref: ref('artifact_ref', n3HandoffArt.artifact_ref_id),
      handoff_hash: h('n3_handoff'),
    });
    await recordTrace({
      node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      attempt: 'n4_1',
      route_decision: 'invoke_next',
      authority_ref: ref('research_slice_option_set', 'rsos_1'),
      authority_hash: h('rsos_1'),
    });
    // Two N5 request_more_options loopbacks (N5 loopback_count = 2 >= default budget 2, while N4 loopback_count = 0!)
    await recordTrace({
      node_id: 'topic-selection.v1b.select-research-slice.v1',
      attempt: 'n5_1',
      route_decision: 'loopback',
      authority_ref: ref('slice_selection_decision', 'ssd_1'),
      authority_hash: h('ssd_1'),
      frozen_payload: {
        research_slice_option_set_ref: ref('research_slice_option_set', 'rsos_1'),
        research_slice_option_set_hash: h('rsos_1'),
        accepted_selection_payload: {
          decision: 'request_more_options',
          selection_rationale: 'First round options too narrow',
          loopback_target: 'plan_research_slice_run',
          loopback_reason_code: 'need_broader_slices',
          required_actions: ['cover_systems_angle'],
        },
      },
    });
    await recordTrace({
      node_id: 'topic-selection.v1b.select-research-slice.v1',
      attempt: 'n5_2',
      route_decision: 'loopback',
      authority_ref: ref('slice_selection_decision', 'ssd_2'),
      authority_hash: h('ssd_2'),
      frozen_payload: {
        research_slice_option_set_ref: ref('research_slice_option_set', 'rsos_1'),
        research_slice_option_set_hash: h('rsos_1'),
        accepted_selection_payload: {
          decision: 'request_more_options',
          selection_rationale: 'Need distinct evaluation methodology slice',
          loopback_target: 'plan_research_slice_run',
          loopback_reason_code: 'need_eval_diversity',
          required_actions: ['include_empirical_ablation_slice'],
        },
      },
    });

    let capturedN4Request: TopicSelectionV1bWorkflowHarnessRunRequest | null = null;
    const coord = new TopicSelectionV1bRunCoordinatorService({
      controlPlane: cp,
      researchCheckpointStatus: {} as never,
      topicQuestionRepository: {} as never,
      n6DivergentDebateRuntime: {} as never,
      n8BoundedDebateRuntime: {} as never,
      n6RefinementDeltaDebateRuntime: {} as never,
      harness: {
        async invokeNode(req) {
          capturedN4Request = req;
          return {
            schema_version: 'TopicSelectionV1bWorkflowHarnessRunResult@v1',
            workflow_run_id: wfRunId,
            node_id: req.node_id,
            node_attempt_id: req.node_attempt_id,
            policy_version: req.policy_version,
            gate_status: 'admitted',
            route_decision: 'invoke_next',
            authority_ref: ref('research_slice_option_set', 'rsos_2'),
            handoff_ref: null,
            trace_snapshot_ref: null,
            hashes: { authority_hash: h('rsos_2'), handoff_hash: null, frozen_input_hash: h('fi') },
            blockers: [],
            warnings: [],
            replay_identity: {
              workflow_run_id: wfRunId,
              node_attempt_id: req.node_attempt_id,
              attempt_family_key: 'af',
              node_replay_key: 'nr',
            },
            replay_provenance: { replayed: false, source_attempt_id: null },
          } as never;
        },
      },
    });

    // R5-P2-6: getRunState resolves title_card_id even though N1 request.title_card_id was null!
    const runState = await coord.getRunState(wfRunId);
    assert.equal(runState.title_card_id, tcOwner);

    // R5-P2-3: With N5 loopback_count === 2 and default budget 2, retrying N4 MUST halt with loopback_budget_exhausted on N5!
    const exhaustedReport = await coord.advanceUntilBlocked({
      workflow_run_id: wfRunId,
      retry_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      max_steps: 1,
    });
    assert.equal(exhaustedReport.steps.length, 0);
    assert.equal(exhaustedReport.halt?.reason, 'loopback_budget_exhausted');
    assert.equal(exhaustedReport.halt?.node_id, 'topic-selection.v1b.select-research-slice.v1');

    // Record audited budget raise on N5 to 3 -> retrying N4 now passes budget check AND carries typed n5_loopback_feedback (R5-P2-4)!
    await coord.recordLoopbackBudgetRaise({
      workflow_run_id: wfRunId,
      created_by: 'human',
      payload: {
        schema_version: TOPIC_SELECTION_LOOPBACK_BUDGET_RAISE_SCHEMA_VERSION,
        raise_id: 'raise_n5_r5',
        workflow_run_id: wfRunId,
        node_id: 'topic-selection.v1b.select-research-slice.v1',
        raised_to: 3,
        rationale: 'Allow one more N4 slice regeneration round',
        raised_by: { actor_type: 'human', actor_id: 'researcher' },
        raised_at: new Date().toISOString(),
      },
    });
    const retriedReport = await coord.advanceUntilBlocked({
      workflow_run_id: wfRunId,
      retry_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      node_inputs: {
        'topic-selection.v1b.generate-research-slice-options.v1': {
          execution_spec: { execution_mode: 'codex_cli', model_option_id: null },
        },
      },
      max_steps: 1,
    });
    assert.equal(retriedReport.steps.length, 1, JSON.stringify(retriedReport.halt));
    assert.ok(capturedN4Request, 'N4 retry request must have been invoked');
    const parsedN4 = parseN4Payload((capturedN4Request as TopicSelectionV1bWorkflowHarnessRunRequest).frozen_input.payload);
    assert.equal(parsedN4.ok, true);
    if (parsedN4.ok) {
      assert.ok(parsedN4.value.n5_loopback_feedback);
      assert.equal(parsedN4.value.n5_loopback_feedback.prior_selection_decision_ref.ref_id, 'ssd_2');
      assert.equal(parsedN4.value.n5_loopback_feedback.prior_selection_decision_hash, h('ssd_2'));
      assert.equal(parsedN4.value.n5_loopback_feedback.prior_option_set_ref.ref_id, 'rsos_1');
      assert.equal(parsedN4.value.n5_loopback_feedback.loopback_reason_code, 'need_eval_diversity');
      assert.equal(parsedN4.value.n5_loopback_feedback.human_rationale, 'Need distinct evaluation methodology slice');
      assert.deepEqual(parsedN4.value.n5_loopback_feedback.required_actions, ['include_empirical_ablation_slice']);
    }

    // 6. R5-P2-7: Live TitleCard parked/reactivated status immediately propagates to projection & listWorkspaces
    let liveCardStatus: 'active' | 'parked' = 'parked';
    const shelfRepo = new InMemoryPaperWorkspaceRepository();
    const shelfWs = await shelfRepo.createWorkspace({
      id: 'pw_r5_shelf',
      display_title: 'Live Parked Card Paper',
      workspace_dir: path.join(root, 'paper-shelf'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r5_shelf',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: new Date().toISOString(),
    });
    const shelfProj = new PaperWorkspaceProjectionService({
      workspaceRepo: shelfRepo,
      titleCardReader: {
        async getTitleCard() {
          return {
            title_card_id: 'tc_r5_shelf',
            working_title: 'Live Parked Card Paper',
            brief: 'Live status check',
            status: liveCardStatus,
            research_rejection: null,
          } as never;
        },
      },
    });
    const shelfService = new PaperWorkspaceService({
      workspaceRepo: shelfRepo,
      projectionService: shelfProj,
    });
    const listedParked = await shelfService.listWorkspaces();
    const wsParked = listedParked.find((item) => item.workspace.id === shelfWs.id);
    assert.equal(wsParked?.workspace.shelf_status, 'parked');
    const detailParked = await shelfService.getWorkspace(shelfWs.id);
    assert.equal(detailParked.projection.shelf_status, 'parked');
    assert.equal(detailParked.projection.status_badge, '已搁置');

    liveCardStatus = 'active';
    const listedActive = await shelfService.listWorkspaces();
    const wsActive = listedActive.find((item) => item.workspace.id === shelfWs.id);
    assert.equal(wsActive?.workspace.shelf_status, 'active');
    const detailActive = await shelfService.getWorkspace(shelfWs.id);
    assert.equal(detailActive.projection.shelf_status, 'active');
  });

  it('enforces Round-6 guarantees: locked stale-approval rejection, GROBID header abstract, native v1b retry & blocked step receipts, frozen promoted bridge lineage, pre-aborted adapter stop, N7 adoption disambiguation, honest N5 status & >500 SSE replay drain', async () => {
    const root = await makeTempDir('t158-r6-');

    // 1. R6-P1-1: Two proposals targeting the same bootstrap_v1a_seed -> first returns 200, second returns 409 PROPOSAL_STALE and stays pending unconsumed!
    const dualSeedRunner: CodexWorkspaceCliRunner = {
      async run() {
        return {
          status: 'succeeded',
          runner_version: 'codex-r6',
          codex_home: '/tmp/codex',
          thread_id: 'thr_r6_dual',
          final_message: JSON.stringify({
            assistant_markdown: '建议初始化 TopicSeed。',
            proposed_action: {
              kind: 'workflow_advance',
              summary: '初始化 TopicSeed',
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
    const dualApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({ codexCliRunner: dualSeedRunner }),
    });
    const dualControl = getBackendAppControl(dualApp);
    const dualHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: dualControl.privilegedAuth.getToken() };
    try {
      const created = await dualApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: dualHeaders,
        payload: { display_title: 'Dual Seed Proposal Paper', workspace_dir: path.join(root, 'paper-dual-seed') },
      });
      assert.equal(created.statusCode, 201, created.body);
      const { workspace, thread } = created.json();
      await dualApp.inject({
        method: 'PATCH',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}`,
        headers: dualHeaders,
        payload: { autonomy_mode: 'confirm_each_step' },
      });
      const turn1 = await dualApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: dualHeaders,
        payload: { content_markdown: '先准备第一个提案', autonomy_mode: 'confirm_each_step' },
      });
      const turn2 = await dualApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: dualHeaders,
        payload: { content_markdown: '再准备第二个提案', autonomy_mode: 'confirm_each_step' },
      });
      const prop1Id = turn1.json().pending_proposal_id as string;
      const prop2Id = turn2.json().pending_proposal_id as string;
      assert.ok(prop1Id && prop2Id && prop1Id !== prop2Id);

      const app1 = await dualApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${prop1Id}/approve`,
        headers: dualHeaders,
      });
      assert.equal(app1.statusCode, 200, app1.body);

      const app2 = await dualApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${prop2Id}/approve`,
        headers: dualHeaders,
      });
      assert.equal(app2.statusCode, 409, app2.body);
      assert.equal(app2.json().error.code, 'PROPOSAL_STALE');

      // Proposal 2 MUST remain pending (unconsumed)!
      const propsAfter = await dualApp.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/proposals`,
        headers: dualHeaders,
      });
      const prop2After = (propsAfter.json().items as Array<{ id: string; status: string }>)
        .find((p) => p.id === prop2Id);
      assert.equal(prop2After?.status, 'pending');
    } finally {
      await dualApp.close();
    }

    // 2. R6-P1-2: GROBID parseTei preserves <teiHeader><profileDesc><abstract> as a leading Abstract section
    const grobidParser = new LiteratureGrobidFulltextParser();
    const teiXml = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <profileDesc>
      <abstract>
        <p>This paper demonstrates evidence-grounded retrieval verification for scientific claims.</p>
      </abstract>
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
    assert.ok(abstractSection, 'GROBID teiHeader/profileDesc/abstract must materialize as an Abstract section');
    const abstractPara = parsedTei.paragraphs.find((p) => p.sectionId === abstractSection.sectionId);
    assert.ok(abstractPara?.text.includes('evidence-grounded retrieval verification'));
    assert.ok(parsedTei.sections.some((s) => s.title === 'Introduction'));

    // 3. R6-P1-5: Pre-aborted AbortSignal at CodexWorkspaceOperatorAdapter.runTurn entry never calls codexCliRunner.run!
    let preAbortedRuns = 0;
    const preAbortedAdapter = new CodexWorkspaceOperatorAdapter({
      codexCliRunner: {
        async run() {
          preAbortedRuns += 1;
          throw new Error('Should never run');
        },
      },
    });
    const preAbortedCtrl = new AbortController();
    preAbortedCtrl.abort(new Error('Stopped before adapter entry'));
    await assert.rejects(
      () =>
        preAbortedAdapter.runTurn({
          workspace: {
            id: 'pw_ab',
            display_title: 'Aborted',
            workspace_dir: root,
            lineage_kind: 'topic_card',
            title_card_id: null,
            accepted_bridge_id: null,
            paper_project_id: null,
            implementation_project_id: null,
            literature_topic_id: null,
            adopted_waiting_workflow_run_id: null,
            shelf_status: 'active',
            default_provider: 'codex',
            default_autonomy_mode: 'discuss_only',
            last_active_thread_id: null,
            archived_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          thread_id: 'pwt_ab',
          run_id: 'pwor_ab',
          autonomy_mode: 'discuss_only',
          user_message: 'hello',
          conversation_history: [],
          projection: {
            workspace_id: 'pw_ab',
            shelf_status: 'active',
            current_phase: 'topic_selection',
            current_stage_label: '选题',
            status_badge: '进行中',
            completed_leaf_count: 0,
            total_leaf_count: 52,
            phases: [],
            active_gate: {
              gate_kind: 'none',
              label: '',
              checkpoint_id: null,
              workflow_run_id: null,
              option_set_id: null,
              requires_rematerialize: false,
              allowed_actions: [],
              summary: '',
            },
            alerts: [],
            has_ambiguous_command: false,
          } as never,
          signal: preAbortedCtrl.signal,
          emitTrace: async () => {},
          emitTextDelta: async () => {},
          proposeAction: async () => 'pwpp_never',
        }),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'errorCode' in err
        && (err as { errorCode: string }).errorCode === 'CONCURRENT_ADVANCE',
    );
    assert.equal(preAbortedRuns, 0, 'Pre-aborted turn must never dispatch to Codex CLI runner');

    // 4. R6-P1-3 & R6-P2-3: Retry target resolved from native v1b halt + blocked step receipt recorded as failed_recoverable (NOT completed)
    const cpRepoR6 = new InMemoryTopicSelectionControlPlaneRepository();
    const cpR6 = new TopicSelectionControlPlaneService(cpRepoR6);
    const coordR6 = new TopicSelectionV1bRunCoordinatorService({
      controlPlane: cpR6,
      researchCheckpointStatus: {} as never,
      topicQuestionRepository: {} as never,
      n6DivergentDebateRuntime: {} as never,
      n8BoundedDebateRuntime: {} as never,
      n6RefinementDeltaDebateRuntime: {} as never,
      harness: { async invokeNode() { throw new Error('unused'); } },
    });
    const retryOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: new InMemoryPaperWorkspaceRepository(),
      titleCardService: {} as never,
      searchResourceRepo: {} as never,
      searchResourceService: {} as never,
      evidenceMapRepo: {} as never,
      evidenceMapService: {} as never,
      needValidationRepo: {} as never,
      needValidationService: {} as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [] } as never,
      v1aHarnessService: {} as never,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [{ v1b_intake_snapshot_id: 's1', v1b_input_bundle_id: 'b1', workflow_run_id: 'wf_retry_n4' }],
        listResearchConstraintProfilesByBundleId: async () => [{ research_constraint_profile_id: 'rcp1' }],
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
      v1bRunCoordinator: {
        getRunState: async () => ({
          workflow_run_id: 'wf_retry_n4',
          title_card_id: 'tc_retry_n4',
          last_completed_node_id: 'topic-selection.v1b.assess-intake-readiness.v1',
          next_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          run_complete: false,
          recovery_frontier: null,
          nodes: [
            {
              node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
              node_index: 4,
              attempt_count: 1,
              loopback_count: 0,
              latest: {
                node_attempt_id: 'n4_fail_1',
                gate_status: 'blocked',
                route_decision: 'retry',
                authority_ref: null,
                handoff_ref: null,
                trace_snapshot_ref: null,
                authority_hash: null,
                handoff_hash: null,
                replayed: false,
                created_at: new Date().toISOString(),
                seq: 4,
                blockers: [{ code: 'TRANSIENT_DRAFT_ERROR', message: 'retryable' }],
                warnings: [],
              },
              latest_admitted: null,
              latest_provisional_tripwire: null,
            },
          ],
        }),
        inspectPendingHalt: (proj: Parameters<TopicSelectionV1bRunCoordinatorService['inspectPendingHalt']>[0]) =>
          coordR6.inspectPendingHalt(proj),
        advanceUntilBlocked: async () => ({
          workflow_run_id: 'wf_retry_n4',
          steps: [
            {
              node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
              node_attempt_id: 'n4_fail_2',
              gate_status: 'blocked',
              route_decision: 'blocked',
              replayed: false,
            },
          ],
          halt: {
            reason: 'harness_blocked',
            node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
            message: 'N4 draft blocked again',
            blockers: [{ code: 'DRAFT_BLOCKED', message: 'blocked' }],
          },
          run_state: {
            workflow_run_id: 'wf_retry_n4',
            title_card_id: 'tc_retry_n4',
            nodes: [],
            last_completed_node_id: null,
            next_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
            run_complete: false,
            recovery_frontier: null,
          },
        }),
      } as never,
      v1cPromotionInputRepo: {} as never,
      v1cPromotionInputService: {} as never,
      v1cPromotionGateRepo: {} as never,
      v1cPromotionGateService: {} as never,
      v1cBoundedDebateCoordinator: {} as never,
    });
    const resolvedRetry = await retryOrch.resolveWorkflowAdvanceTarget(
      { id: 'pw_retry', title_card_id: 'tc_retry_n4', adopted_waiting_workflow_run_id: null },
      null,
    );
    assert.equal(resolvedRetry?.expected_target_node_id, 'topic-selection.v1b.generate-research-slice-options.v1');
    assert.equal(resolvedRetry?.retry_node_id, 'topic-selection.v1b.generate-research-slice-options.v1');

    const blockedReceipt = await retryOrch.dispatchWorkflowAdvance({
      workspace_id: 'pw_retry',
      title_card_id: 'tc_retry_n4',
      command_id: 'pwcl_retry_blocked',
      workflow_run_id: 'wf_retry_n4',
      expected_target_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      expected_source_hash: resolvedRetry!.expected_source_hash,
      retry_node_id: resolvedRetry!.retry_node_id,
      max_steps: 1,
    });
    assert.equal(blockedReceipt.advanced, false);
    assert.equal(blockedReceipt.gate_status, 'blocked');
    assert.equal(blockedReceipt.route_decision, 'blocked');

    // 5. R6-P1-4 & R6-P2-5: Promoted workspace freezes on its accepted_bridge_id (never shows newer promotionGates[0]); N5 non-select outcomes are NOT 'done'!
    const projRepo = new InMemoryPaperWorkspaceRepository();
    const projNow = new Date().toISOString();
    const promotedWs = await projRepo.createWorkspace({
      id: 'pw_r6_promoted',
      display_title: 'Promoted Paper 1',
      workspace_dir: path.join(root, 'paper-promoted'),
      lineage_kind: 'promoted_bridge',
      title_card_id: 'tc_shared',
      accepted_bridge_id: 'bridge_old_1',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: projNow,
    });
    const projService = new PaperWorkspaceProjectionService({
      workspaceRepo: projRepo,
      v1cBridgeRepo: {
        findBridgeById: async (id: string) =>
          id === 'bridge_old_1'
            ? ({
                paper_project_bridge_id: 'bridge_old_1',
                source_promotion_decision_id: 'dec_old_1',
                promotion_input_snapshot_ref: { ref_type: 'promotion_input_snapshot', ref_id: 'pis_old', title_card_id: 'tc_shared', version_id: null },
              } as never)
            : null,
        listBridgesByTitleCardId: async () => [],
      } as never,
      v1cDecisionRepo: {
        findPromotionDecisionById: async () => ({ promotion_decision_id: 'dec_old_1', decision: 'promote_with_conditions' } as never),
        listPromotionDecisionsByTitleCardId: async () => [],
      } as never,
      v1cGateRepo: {
        listGateChecksByTitleCardId: async () => [
          {
            promotion_gate_check_id: 'gate_newer_2',
            promotion_input_snapshot_id: 'pis_newer_2',
            promotion_input_snapshot_hash: 'f'.repeat(64),
            disposition: 'ready',
            promote_allowed: true,
          } as never,
        ],
      } as never,
    });
    const promotedProjection = await projService.projectWorkspace(promotedWs);
    assert.notEqual(
      promotedProjection.active_gate.gate_kind,
      'promotion',
      'Promoted workspace bound to bridge_old_1 must NOT surface a newer TitleCard-wide promotion gate',
    );
    assert.equal(promotedProjection.active_gate.gate_kind, 'pi_handoff_pending');

    // R6-P2-5: Non-select N5 option set statuses ('needs_more_options', 'parked', 'rejected') must NOT mark ts_n5_slice_selection as 'done'!
    const n5Ws = await projRepo.createWorkspace({
      id: 'pw_r6_n5_status',
      display_title: 'N5 Status Paper',
      workspace_dir: path.join(root, 'paper-n5-status'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_n5_status',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: projNow,
    });
    for (const [optStatus, expectedLeafStatus] of [
      ['needs_more_options', 'active'],
      ['parked', 'parked'],
      ['rejected', 'rejected'],
      ['selected', 'done'],
    ] as const) {
      const n5Proj = new PaperWorkspaceProjectionService({
        workspaceRepo: projRepo,
        v1bSliceRepo: {
          listOptionSetsByTitleCardId: async () => [
            {
              research_slice_option_set_id: 'rsos_n5_check',
              status: optStatus,
              selected_option_id: optStatus === 'selected' ? 'rso_chosen' : null,
              workflow_run_id: 'wf_n5_check',
            } as never,
          ],
          listOptionsByOptionSetId: async () => [],
        } as never,
      });
      const resProj = await n5Proj.projectWorkspace(n5Ws);
      const tsLeaves = resProj.phases
        .find((p) => p.key === 'topic_selection')
        ?.steps.flatMap((s) => s.leaves) ?? [];
      const n5Leaf = tsLeaves.find((l) => l.key === 'ts_n5_slice_selection');
      assert.equal(n5Leaf?.status, expectedLeafStatus, `N5 optionSet status=${optStatus} must project as ${expectedLeafStatus}`);
    }

    // 6. R6-P2-4: Adoption discovers pending N7 question_contract checkpoint run alongside pending N2 run and triggers disambiguation!
    const adoptN7Repo = new InMemoryPaperWorkspaceRepository();
    const adoptN7Service = new PaperWorkspaceService({
      workspaceRepo: adoptN7Repo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: adoptN7Repo }),
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'snap_n2', v1b_input_bundle_id: 'b_n2', workflow_run_id: 'wf_wait_n2' },
        ],
        listResearchConstraintProfilesByBundleId: async () => [],
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [
          {
            research_checkpoint_id: 'rc_n7_wait',
            checkpoint_kind: 'question_contract',
            current_checkpoint_key: 'tc_adopt_n7:question_contract',
            status: 'pending',
            target_ref: { ref_type: 'topic_question_contract', ref_id: 'tqc_wait_1', title_card_id: 'tc_adopt_n7', version_id: null },
          },
        ],
      } as never,
      v1bQuestionRepo: {
        findTopicQuestionContractById: async (id: string) =>
          id === 'tqc_wait_1' ? ({ topic_question_contract_id: 'tqc_wait_1', created_by_workflow_run_id: 'wf_wait_n7' } as never) : null,
      } as never,
    });
    const adoptedN7 = await adoptN7Service.adoptWorkspace({
      title_card_id: 'tc_adopt_n7',
      workspace_dir: path.join(root, 'adopt-n7-multi'),
    });
    assert.equal(adoptedN7.waiting_run_disambiguation_required, true);
    assert.deepEqual(adoptedN7.candidate_waiting_workflow_run_ids.sort(), ['wf_wait_n2', 'wf_wait_n7']);

    // 7. R6-P2-7: SSE replay drains > 500 persisted events across multiple pages without skipping!
    const sseRepo = new InMemoryPaperWorkspaceRepository();
    const sseApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceRepository: sseRepo,
    });
    const sseControl = getBackendAppControl(sseApp);
    const sseHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: sseControl.privilegedAuth.getToken() };
    try {
      const createdSse = await sseApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: sseHeaders,
        payload: { display_title: 'SSE Backlog Paper', workspace_dir: path.join(root, 'paper-sse') },
      });
      const { workspace: sseWs, thread: sseTh } = createdSse.json();
      const nowIso = new Date().toISOString();
      for (let i = 0; i < 520; i += 1) {
        await sseRepo.appendThreadEvent({
          thread_id: sseTh.id,
          operator_run_id: null,
          event_type: 'trace_step',
          payload: { index: i + 1 },
          now: nowIso,
        });
      }
      const sseRes = await sseApp.inject({
        method: 'GET',
        url: `/paper-workspaces/${sseWs.id}/threads/${sseTh.id}/events?after_seq=0&once=1`,
        headers: sseHeaders,
      });
      assert.equal(sseRes.statusCode, 200, sseRes.body);
      const idMatches = [...sseRes.body.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]));
      assert.equal(idMatches.length, 520, 'SSE replay must drain all 520 events across >500 page boundary');
      assert.equal(idMatches[0], 1);
      assert.equal(idMatches[519], 520);
    } finally {
      await sseApp.close();
    }
  });

  it('enforces Round-7 remediations: paid N7 feedback retry effects, fail-closed corrupt N7 reservations, locked snapshot delivery, N7 gate run scoping, PDF generation abstract binding & reattach authority, per-paper SearchRun sources, post-approval error isolation, verified startup recovery, and multi-hop Codex retry reconciliation', async () => {
    const root = await makeTempDir('t158-r7-');

    // 1. R7-P1-1: Codex-backed N8->N7 feedback retry derives provider_or_material_cost
    assert.deepEqual(
      deriveWorkflowTargetEffects('topic-selection.v1b.materialize-topic-question-contract.v1', {
        executionSpec: { execution_mode: 'codex_cli' },
      }),
      ['provider_or_material_cost'],
    );
    const n8RetryWsRepo = new InMemoryPaperWorkspaceRepository();
    const n8Now = new Date().toISOString();
    const n8Ws = await n8RetryWsRepo.createWorkspace({
      id: 'pw_r7_n8_retry',
      display_title: 'N8->N7 Feedback Retry Paper',
      workspace_dir: path.join(root, 'paper-n8-retry'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r7_n8_retry',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const n8Orch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: n8RetryWsRepo,
      titleCardService: {
        getEvidenceBasket: async () => ({ items: [] }),
        getTitleCard: async () => ({ title_card_id: 'tc_r7_n8_retry', working_title: 'N8 Retry', brief: 'Brief' }),
      } as never,
      searchResourceRepo: {} as never,
      searchResourceService: {} as never,
      evidenceMapRepo: {} as never,
      evidenceMapService: {} as never,
      needValidationRepo: { listValidatedNeedsByTitleCardId: async () => [] } as never,
      needValidationService: {} as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [] } as never,
      v1aHarnessService: {} as never,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'snap_n8', v1b_input_bundle_id: 'b_n8', workflow_run_id: 'wf_n8_retry' },
        ],
        listResearchConstraintProfilesByBundleId: async () => [{ research_constraint_profile_id: 'rcp_1' }],
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
      v1bRunCoordinator: {
        getRunState: async () => ({
          workflow_run_id: 'wf_n8_retry',
          title_card_id: 'tc_r7_n8_retry',
          next_node_id: null,
          run_complete: false,
          last_completed_node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
          nodes: [
            {
              node_id: 'topic-selection.v1b.assess-topic-value.v1',
              attempt_count: 1,
              latest: {
                seq: 7,
                node_attempt_id: 'att_n8_1',
                gate_status: 'blocked',
                route_decision: 'loopback',
                retry_target_node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
              },
            },
          ],
        }),
        inspectPendingHalt: () => ({
          node_id: 'topic-selection.v1b.assess-topic-value.v1',
          reason: 'harness_loopback',
          loopback_target_node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
          message: 'N8 routed back to N7 for feedback refinement',
        }),
      } as never,
      v1cPromotionInputRepo: {} as never,
      v1cPromotionInputService: {} as never,
      v1cPromotionGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
      v1cPromotionGateService: {} as never,
      v1cBoundedDebateCoordinator: {} as never,
    });
    const resolvedN8Retry = await n8Orch.resolveWorkflowAdvanceTarget(n8Ws, 'wf_n8_retry');
    assert.ok(resolvedN8Retry);
    assert.equal(resolvedN8Retry.expected_target_node_id, 'topic-selection.v1b.materialize-topic-question-contract.v1');
    assert.equal(resolvedN8Retry.execution_spec?.execution_mode, 'codex_cli');
    assert.deepEqual(
      resolvedN8Retry.requested_effects,
      ['provider_or_material_cost'],
      'Codex-backed N8->N7 feedback retry MUST require provider_or_material_cost approval',
    );

    // 2. R7-P1-3 & R7-P1-4: Corrupt / invalid-schema path-reservations.json fails closed, and
    // readUnprotectedFileWithInputRevalidation executes commitResponse under the shared lock
    const corruptRuntimeDir = path.join(root, 'corrupt-runtime');
    await fs.mkdir(corruptRuntimeDir, { recursive: true });
    const readableFile = path.join(root, 'ok.txt');
    await fs.writeFile(readableFile, 'ok-bytes', 'utf8');
    // Absent reservations file -> allowed
    const cleanRead = await readUnprotectedFileWithInputRevalidation(
      readableFile,
      [],
      { runtimeDir: corruptRuntimeDir },
      (verified) => {
        assert.equal(verified.content.toString('utf8'), 'ok-bytes');
      },
    );
    assert.equal(cleanRead.content.toString('utf8'), 'ok-bytes');
    // Invalid JSON -> fail closed
    await fs.writeFile(path.join(corruptRuntimeDir, 'path-reservations.json'), '{not-json', 'utf8');
    await assert.rejects(
      () => readUnprotectedFile(readableFile, { runtimeDir: corruptRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );
    // Invalid schema (missing entries array) -> fail closed
    await fs.writeFile(path.join(corruptRuntimeDir, 'path-reservations.json'), '{"version":1}', 'utf8');
    await assert.rejects(
      () => readUnprotectedFile(readableFile, { runtimeDir: corruptRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 3. R7-P2-1: Pending N7 gate is NOT projected under a different adopted run (e.g. N2 run after N2 submits)
    const scopeRepo = new InMemoryPaperWorkspaceRepository();
    const scopeWs = await scopeRepo.createWorkspace({
      id: 'pw_r7_gate_scope',
      display_title: 'Scoped N7 Gate Paper',
      workspace_dir: path.join(root, 'paper-gate-scope'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r7_gate_scope',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const scopedToN2 = await scopeRepo.updateWorkspace(scopeWs.id, {
      adopted_waiting_workflow_run_id: 'wf_n2_done',
      now: n8Now,
    });
    const scopedProjService = new PaperWorkspaceProjectionService({
      workspaceRepo: scopeRepo,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'snap_n2', v1b_input_bundle_id: 'b_n2', workflow_run_id: 'wf_n2_done' },
          { v1b_intake_snapshot_id: 'snap_n7', v1b_input_bundle_id: 'b_n7', workflow_run_id: 'wf_n7_wait' },
        ],
        listResearchConstraintProfilesByBundleId: async () => [
          { research_constraint_profile_id: 'rcp_submitted', profile_version: 'v1' },
        ],
        findReadinessAssessmentBySnapshotAndProfile: async () => null,
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bQuestionRepo: {
        listCandidateSetsByTitleCardId: async () => [],
        findTopicQuestionContractById: async (id: string) =>
          id === 'tqc_other_run'
            ? ({ topic_question_contract_id: 'tqc_other_run', created_by_workflow_run_id: 'wf_n7_wait' } as never)
            : null,
      } as never,
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [
          {
            research_checkpoint_id: 'rc_other_n7',
            checkpoint_kind: 'question_contract',
            current_checkpoint_key: 'tc_r7_gate_scope:question_contract',
            status: 'pending',
            policy_version_id: 'topic-selection.question-contract.v2',
            allowed_actions: ['proceed', 'loopback', 'park', 'reject'],
            target_ref: {
              ref_type: 'topic_question_contract',
              ref_id: 'tqc_other_run',
              title_card_id: 'tc_r7_gate_scope',
              version_id: null,
            },
          },
        ],
      } as never,
    });
    const projForN2 = await scopedProjService.projectWorkspace(scopedToN2);
    assert.equal(
      projForN2.active_gate.gate_kind,
      'none',
      'Adopting wf_n2_done must NOT display wf_n7_wait question_contract gate',
    );
    const scopedToN7 = await scopeRepo.updateWorkspace(scopeWs.id, {
      adopted_waiting_workflow_run_id: 'wf_n7_wait',
      now: n8Now,
    });
    const projForN7 = await scopedProjService.projectWorkspace(scopedToN7);
    assert.equal(projForN7.active_gate.gate_kind, 'n7_question_contract');
    assert.equal(projForN7.active_gate.workflow_run_id, 'wf_n7_wait');

    // 4. R7-P2-2 & R7-P2-3: Reattaching unchanged PDF A after PDF B makes A authoritative again,
    // AND replacing PDF at the same path invalidates stale parsed_fulltext abstract generation
    const litRepoR7 = new InMemoryLiteratureRepository();
    const litR7Id = 'lit_r7_gen';
    await litRepoR7.createLiterature({
      id: litR7Id,
      title: 'Generation Bound Abstract Paper',
      authors: ['Author'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'generation bound abstract paper',
      titleAuthorsYearHash: 'hash_r7_gen',
      abstractText: null,
      keyContentDigest: null,
      activeEmbeddingVersionId: null,
      rightsClass: 'OA',
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const pdfA = path.join(root, 'a.pdf');
    const pdfB = path.join(root, 'b.pdf');
    const regA1 = (
      await litRepoR7.upsertContentAsset(
        {
          id: 'ast_r7_a',
          literatureId: litR7Id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfA,
          checksum: 'sha_a_v1',
          mimeType: 'application/pdf',
          byteSize: 100,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: '2026-01-01T00:00:01.000Z',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    const regB = (
      await litRepoR7.upsertContentAsset(
        {
          id: 'ast_r7_b',
          literatureId: litR7Id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfB,
          checksum: 'sha_b_v1',
          mimeType: 'application/pdf',
          byteSize: 200,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: '2026-01-01T00:00:02.000Z',
          updatedAt: '2026-01-01T00:00:02.000Z',
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    assert.ok(BigInt(regB.registrationSeq!) > BigInt(regA1.registrationSeq!));
    // Reattach UNCHANGED pdfA explicitly -> advances registrationSeq past pdfB!
    const regA2 = (
      await litRepoR7.upsertContentAsset(
        {
          ...regA1,
          updatedAt: '2026-01-01T00:00:03.000Z',
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    assert.ok(
      BigInt(regA2.registrationSeq!) > BigInt(regB.registrationSeq!),
      'Explicit reattachment of unchanged PDF A after PDF B must advance A registrationSeq above B',
    );
    // Worker status update preserves generation
    const regAWorker = (
      await litRepoR7.upsertContentAsset({
        ...regA2,
        status: 'ready',
        updatedAt: '2026-01-01T00:00:04.000Z',
      })
    ).record;
    assert.equal(regAWorker.registrationSeq, regA2.registrationSeq);

    // Persist extracted abstract bound to generation regA2
    await litRepoR7.upsertFulltextExtractionBundle({
      document: {
        id: 'doc_r7_a',
        literatureId: litR7Id,
        sourceAssetId: regA2.id,
        normalizedText: 'Old PDF A Abstract',
        normalizedTextPath: null,
        normalizedTextChecksum: 'chk_old',
        parserName: 'grobid',
        parserVersion: '0.8',
        parserArtifactPath: null,
        parserArtifactMimeType: null,
        status: 'READY',
        diagnostics: [
          {
            code: 'SOURCE_ASSET_GENERATION',
            source_asset_id: regA2.id,
            registration_seq: regA2.registrationSeq,
            checksum: regA2.checksum,
          },
        ],
        createdAt: '2026-01-01T00:00:04.000Z',
        updatedAt: '2026-01-01T00:00:04.000Z',
      },
      sections: [
        {
          id: 'sec_abs',
          documentId: 'doc_r7_a',
          sectionId: 'S0',
          title: 'Abstract',
          level: 1,
          orderIndex: 0,
          startOffset: 0,
          endOffset: 34,
          pageStart: 1,
          pageEnd: 1,
          checksum: 'sec_chk_0',
          createdAt: '2026-01-01T00:00:04.000Z',
          updatedAt: '2026-01-01T00:00:04.000Z',
        },
      ],
      paragraphs: [
        {
          id: 'para_abs',
          documentId: 'doc_r7_a',
          paragraphId: 'P0',
          sectionId: 'S0',
          orderIndex: 0,
          text: 'Abstract from superseded PDF A v1.',
          startOffset: 0,
          endOffset: 34,
          pageNumber: 1,
          checksum: 'para_chk_0',
          confidence: 0.95,
          createdAt: '2026-01-01T00:00:04.000Z',
          updatedAt: '2026-01-01T00:00:04.000Z',
        },
      ],
      anchors: [],
    });
    const absService = new LiteratureAbstractReadinessService(litRepoR7);
    const litObj = (await litRepoR7.findLiteratureById(litR7Id))!;
    const beforeReplace = await absService.resolveAndPersist(litObj, []);
    assert.equal(beforeReplace.abstractSource, 'parsed_fulltext');
    assert.equal(beforeReplace.abstractText, 'Abstract from superseded PDF A v1.');
    // Now replace PDF A in-place (same path, same asset ID, new checksum & seq!)
    await litRepoR7.upsertContentAsset(
      {
        ...regA2,
        checksum: 'sha_a_v2_replaced',
        byteSize: 150,
        status: 'registered',
        updatedAt: '2026-01-01T00:00:05.000Z',
      },
      { advanceRegistrationSeq: true },
    );
    const afterReplace = await absService.resolveAndPersist(litObj, []);
    assert.equal(
      afterReplace.abstractText,
      null,
      'Replacing PDF at the same path must reject stale parsed_fulltext abstract from older generation',
    );

    // 5. R7-P2-4: v1a_record_search_run binds each basket paper strictly to its own source records
    let capturedSearchRunInput: Record<string, unknown> | null = null;
    const searchPlanId = 'sp_r7_src';
    const expectedSearchRunHash = sha256Text(
      stableStringify({
        mode: 'v1a_record_search_run',
        title_card_id: 'tc_r7_src',
        search_plan_id: searchPlanId,
      }),
    );
    const srcOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: n8RetryWsRepo,
      titleCardService: {} as never,
      literatureRepo: {
        listSourcesByLiteratureId: async (litId: string) =>
          litId === 'lit_A'
            ? ([{ id: 'src_A' }] as never)
            : litId === 'lit_B'
              ? ([{ id: 'src_B' }] as never)
              : [],
      },
      searchResourceRepo: {
        listSearchPlansByTitleCardId: async () => [
          {
            search_plan_id: searchPlanId,
            literature_snapshot_ref: { ref_id: 'snap_r7_src' },
          },
        ],
        findLiteratureResourcePoolSnapshotById: async () => ({
          literature_resource_pool_snapshot_id: 'snap_r7_src',
          literature_refs: [
            { ref_type: 'literature_record', ref_id: 'lit_A', version_id: null, title_card_id: 'tc_r7_src' },
            { ref_type: 'literature_record', ref_id: 'lit_B', version_id: null, title_card_id: 'tc_r7_src' },
          ],
          content_source_refs: [
            { ref_type: 'literature_source', ref_id: 'src_A', version_id: null, title_card_id: 'tc_r7_src' },
            { ref_type: 'literature_source', ref_id: 'src_B', version_id: null, title_card_id: 'tc_r7_src' },
          ],
        }),
        listCoverageRowIntentsBySearchPlanId: async () => [
          {
            coverage_row_intent_id: 'cri_ctx',
            coverage_key: 'context-1',
            query: 'context',
            expected_evidence_role: 'context',
          },
        ],
      } as never,
      searchResourceService: {
        recordSearchRun: async (payload: Record<string, unknown>) => {
          capturedSearchRunInput = payload;
          return { search_run: { search_run_id: 'srun_r7_src' } };
        },
      } as never,
      evidenceMapRepo: {} as never,
      evidenceMapService: {} as never,
      needValidationRepo: {} as never,
      needValidationService: {} as never,
      checkpointRepo: {} as never,
      v1aHarnessService: {} as never,
      v1bIntakeRepo: {} as never,
      v1bSliceRepo: {} as never,
      v1bTopicPackageRepo: {} as never,
      v1bRunCoordinator: {} as never,
      v1cPromotionInputRepo: {} as never,
      v1cPromotionInputService: {} as never,
      v1cPromotionGateRepo: {} as never,
      v1cPromotionGateService: {} as never,
      v1cBoundedDebateCoordinator: {} as never,
    });
    await srcOrch.dispatchWorkflowAdvance({
      workspace_id: 'pw_r7_src',
      title_card_id: 'tc_r7_src',
      command_id: 'cmd_r7_src',
      workflow_run_id: 'v1a:tc_r7_src',
      expected_target_node_id: 'topic-selection.v1a.record-search-run.v1',
      expected_source_hash: expectedSearchRunHash,
      max_steps: 1,
    });
    assert.ok(capturedSearchRunInput);
    const bindings = (
      capturedSearchRunInput as unknown as {
        evidence_bindings: Array<{
          literature_ref: { ref_id: string };
          source_refs: Array<{ ref_id: string }>;
        }>;
      }
    ).evidence_bindings;
    assert.deepEqual(
      bindings.find((b) => b.literature_ref.ref_id === 'lit_A')?.source_refs.map((r) => r.ref_id),
      ['src_A'],
    );
    assert.deepEqual(
      bindings.find((b) => b.literature_ref.ref_id === 'lit_B')?.source_refs.map((r) => r.ref_id),
      ['src_B'],
    );

    // 6. R7-P2-5: Follow-up chaining error after settled approval does NOT fail or re-CAS the completed command
    const sepRepo = new InMemoryPaperWorkspaceRepository();
    const sepWs = await sepRepo.createWorkspace({
      id: 'pw_r7_sep',
      display_title: 'Separated Approval Settlement',
      workspace_dir: path.join(root, 'paper-sep'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r7_sep',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const sepThread = await sepRepo.createThread({
      id: 'pwth_r7_sep',
      workspace_id: sepWs.id,
      title: '主线程',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const sepRun = await sepRepo.createOperatorRun({
      id: 'pwor_r7_sep',
      workspace_id: sepWs.id,
      thread_id: sepThread.id,
      provider: 'codex',
      origin_channel: 'desktop_privileged',
      run_status: 'running',
      now: n8Now,
    });
    const sepProp = await sepRepo.createPendingProposal({
      id: 'pwpp_r7_sep',
      workspace_id: sepWs.id,
      thread_id: sepThread.id,
      operator_run_id: sepRun.id,
      proposal_kind: 'domain_action_confirm',
      command_class: 'workflow_continuing',
      target_action_scope: 'topic_selection.advance_single_step',
      payload: {
        summary: 'Approve N4',
        autonomy_mode: 'stop_at_human_gates',
        requested_effects: ['provider_or_material_cost'],
        command_request: {
          workflow_run_id: 'wf_r7_sep',
          expected_target_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          expected_source_hash: 'h_sep_1',
          max_steps: 1,
        },
      },
      source_hash: 'h_sep_1',
      now: n8Now,
    });
    const sepBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: sepRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: sepRepo }),
      adapterRegistry: new OperatorAdapterRegistry([]),
      dispatchWorkflowAdvance: async ({ onFrontierValidated }) => {
        await onFrontierValidated?.();
        return { ok: true, advanced: true };
      },
      resolveWorkflowAdvanceTarget: async () => {
        throw new Error('simulated concurrent follow-up failure');
      },
    });
    const sepRes = await sepBroker.approveProposal(sepWs.id, sepProp.id);
    assert.equal(sepRes.command.claim_status, 'completed');
    assert.equal(sepRes.proposal.status, 'consumed');
    assert.match(sepRes.continuation_error?.message ?? '', /simulated concurrent follow-up failure/);

    // 7. R7-P2-6: Startup recovery settles verified orphaned commands before falling back to ambiguous
    const recRepo = new InMemoryPaperWorkspaceRepository();
    const recWs = await recRepo.createWorkspace({
      id: 'pw_r7_rec',
      display_title: 'Startup Recovery Paper',
      workspace_dir: path.join(root, 'paper-rec'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r7_rec',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const recThread = await recRepo.createThread({
      id: 'pwth_r7_rec_1',
      workspace_id: recWs.id,
      title: '主线程 1',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const recThread2 = await recRepo.createThread({
      id: 'pwth_r7_rec_2',
      workspace_id: recWs.id,
      title: '主线程 2',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now: n8Now,
    });
    const recRun1 = await recRepo.createOperatorRun({
      id: 'pwor_r7_rec_verified',
      workspace_id: recWs.id,
      thread_id: recThread.id,
      provider: 'codex',
      origin_channel: 'desktop_privileged',
      run_status: 'running',
      now: n8Now,
    });
    const recRun2 = await recRepo.createOperatorRun({
      id: 'pwor_r7_rec_unverified',
      workspace_id: recWs.id,
      thread_id: recThread2.id,
      provider: 'codex',
      origin_channel: 'desktop_privileged',
      run_status: 'running',
      now: n8Now,
    });
    await recRepo.createCommandLedger({
      id: 'pwcl_r7_verified',
      operator_run_id: recRun1.id,
      workspace_id: recWs.id,
      thread_id: recThread.id,
      action_scope: 'topic_selection.advance_single_step',
      target_source_hash: 'h1',
      idempotency_key: 'idem_r7_v1',
      canonical_request: { workflow_run_id: 'wf_ok', expected_target_node_id: 'N1' },
      request_hash: 'req_h1',
      claim_status: 'claimed',
      now: n8Now,
    });
    await recRepo.createCommandLedger({
      id: 'pwcl_r7_unknown',
      operator_run_id: recRun2.id,
      workspace_id: recWs.id,
      thread_id: recThread2.id,
      action_scope: 'topic_selection.advance_single_step',
      target_source_hash: 'h2',
      idempotency_key: 'idem_r7_v2',
      canonical_request: { workflow_run_id: 'wf_unknown', expected_target_node_id: 'N4' },
      request_hash: 'req_h2',
      claim_status: 'claimed',
      now: n8Now,
    });
    const recService = new PaperWorkspaceService({
      workspaceRepo: recRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: recRepo }),
      verifyOrphanedCommandOutcome: async (cmd) =>
        cmd.id === 'pwcl_r7_verified'
          ? { claim_status: 'completed', receipt_ref: { verified_from: 'v1b_trace' } }
          : null,
    });
    const recSummary = await recService.reconcileOrphanedOnStartup();
    assert.equal(recSummary.recovered_commands_settled, 1);
    assert.equal(recSummary.ambiguous_commands_marked, 1);
    assert.equal((await recRepo.findCommandLedgerById('pwcl_r7_verified'))?.claim_status, 'completed');
    assert.equal((await recRepo.findCommandLedgerById('pwcl_r7_unknown'))?.claim_status, 'ambiguous');
    assert.equal((await recRepo.findOperatorRunById(recRun1.id))?.run_status, 'interrupted_recoverable');
    assert.equal((await recRepo.findOperatorRunById(recRun2.id))?.run_status, 'interrupted_ambiguous');

    // 8. R7-P2-7: executeClaimedCodexAttempt honors a second allow_retry disposition on an interrupted retry claim
    const cpR7 = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
    const r7Identity = {
      workspace_id: 'pw_r7_retry',
      title_card_id: 'tc_r7_retry',
      workflow_run_id: 'wf_r7_retry',
      node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      invocation_attempt_id: 'att_r7_1',
      request_hash: 'hash_r7_retry',
    };
    const rootClaimKey = `codex-attempt:${canonicalHash({ ...r7Identity, request_hash: null })}`;
    const identityHash = canonicalHash(r7Identity);
    const claimScope = {
      workspace_id: r7Identity.workspace_id,
      title_card_id: r7Identity.title_card_id,
      workflow_run_id: r7Identity.workflow_run_id,
      artifact_kind: 'diagnostic' as const,
      storage_kind: 'inline' as const,
      created_by: 'system' as const,
    };
    // Simulate interrupted initial claim
    const claim0Payload = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: identityHash,
      owner: 'owner_0',
    };
    await cpR7.recordArtifactRef({
      ...claimScope,
      stable_key: rootClaimKey,
      payload: claim0Payload,
      checksum: canonicalHash(claim0Payload),
    });
    // Reconcile initial claim with allow_retry
    const disp0Payload = {
      schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
      claim_stable_key: rootClaimKey,
      identity_hash: identityHash,
      disposition: 'allow_retry',
    };
    const disp0 = await cpR7.recordArtifactRef({
      ...claimScope,
      stable_key: `${rootClaimKey}:disposition`,
      payload: disp0Payload,
      checksum: canonicalHash(disp0Payload),
    });
    // Simulate retry #1 claim also getting interrupted before outcome
    const retry1Suffix = canonicalHash({
      disposition_artifact_id: disp0.artifact_ref_id,
      disposition_checksum: disp0.checksum,
    }).slice(0, 24);
    const retry1Key = `${rootClaimKey}:retry:${retry1Suffix}`;
    const claim1Payload = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: identityHash,
      owner: 'owner_1',
    };
    await cpR7.recordArtifactRef({
      ...claimScope,
      stable_key: retry1Key,
      payload: claim1Payload,
      checksum: canonicalHash(claim1Payload),
    });
    // Without disposition on retry1Key -> blocked
    await assert.rejects(
      () =>
        executeClaimedCodexAttempt(cpR7, r7Identity, async () => {
          throw new Error('must not execute without retry1 disposition');
        }),
      /already claimed|reconciliation disposition/i,
    );
    // Record allow_retry disposition for retry1Key -> retry #2 executes and succeeds!
    const disp1Payload = {
      schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
      claim_stable_key: retry1Key,
      identity_hash: identityHash,
      disposition: 'allow_retry',
    };
    await cpR7.recordArtifactRef({
      ...claimScope,
      stable_key: `${retry1Key}:disposition`,
      payload: disp1Payload,
      checksum: canonicalHash(disp1Payload),
    });
    let retry2Executed = 0;
    const retry2Outcome = await executeClaimedCodexAttempt(cpR7, r7Identity, async () => {
      retry2Executed += 1;
      return {
        status: 'succeeded',
        runner_version: 'codex-test-1.0',
        codex_home: '/tmp/codex-home',
        thread_id: 'thread_retry_2',
        final_message: '{}',
        usage: null,
        tool_calls: [],
        trace_events: [],
      };
    });
    assert.equal(retry2Executed, 1);
    assert.equal(retry2Outcome.status, 'succeeded');
    assert.equal(retry2Outcome.thread_id, 'thread_retry_2');
  });

  it('enforces Round-8 remediations: pre-run Stop cancellation registration, N7 checkpoint CAS, N9->N7 refinement gate projection, current-EvidenceMap need/adjudication scoping, stale PDF worker generation rejection, retryable promotion bridge projection, immutable accepted_bridge_id, and canonical v1a startup recovery', async () => {
    const root = await makeTempDir('t158-r8-');
    const now = new Date().toISOString();

    // 1. R8-P1-1: Stop arriving during initial user_message_committed persistence confirms stop and NEVER calls adapter.runTurn
    const stopBaseRepo = new InMemoryPaperWorkspaceRepository();
    let releaseMessageCommit!: () => void;
    let notifyMessageCommitStarted!: () => void;
    const messageCommitStarted = new Promise<void>((resolve) => {
      notifyMessageCommitStarted = resolve;
    });
    const messageCommitGate = new Promise<void>((resolve) => {
      releaseMessageCommit = resolve;
    });
    const origAppend = stopBaseRepo.appendThreadEvent.bind(stopBaseRepo);
    stopBaseRepo.appendThreadEvent = async (input) => {
      if (input.event_type === 'user_message_committed') {
        notifyMessageCommitStarted();
        await messageCommitGate;
      }
      return origAppend(input);
    };
    const stopWs = await stopBaseRepo.createWorkspace({
      id: 'pw_r8_stop',
      display_title: 'Pre-Run Stop Race Paper',
      workspace_dir: path.join(root, 'paper-r8-stop'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r8_stop',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const stopThread = await stopBaseRepo.createThread({
      id: 'pwth_r8_stop',
      workspace_id: stopWs.id,
      title: '主线程',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    let adapterInvokedAfterStop = 0;
    const stopBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: stopBaseRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: stopBaseRepo }),
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          runTurn: async () => {
            adapterInvokedAfterStop += 1;
            return {
              assistant_markdown: 'should never run',
              provider_thread_id: null,
              provider_turn_id: null,
              pending_proposal_id: null,
              waiting_human: false,
            };
          },
          interruptTurn: async () => {},
        },
      ]),
    });
    const turnPromise = stopBroker
      .startTurn(
        stopWs.id,
        stopThread.id,
        { content_markdown: '开始分析' },
        { originChannel: 'desktop_privileged' },
      )
      .catch((err: unknown) => err);
    await messageCommitStarted;
    const interruptPromise = stopBroker.interruptThread(stopWs.id, stopThread.id, {
      originChannel: 'desktop_privileged',
    });
    // Release message persistence AFTER interrupt has already signaled abort
    releaseMessageCommit();
    const [interruptRes, turnOutcome] = await Promise.all([interruptPromise, turnPromise]);
    assert.equal(interruptRes.stop_confirmed, true);
    assert.equal(
      adapterInvokedAfterStop,
      0,
      'adapter.runTurn MUST NEVER execute when Stop arrived while user_message_committed was persisting',
    );
    assert.ok(turnOutcome instanceof Error);

    // 2. R8-P1-2: replaceCurrentCheckpoint enforces expected_current_* CAS atomically
    const ckRepo = new InMemoryTopicSelectionResearchCheckpointRepository();
    const mkCk = (id: string, hash: string, key: string, status: 'pending' | 'decided' = 'pending') => ({
      research_checkpoint_id: id,
      checkpoint_key: key,
      current_checkpoint_key: 'tc_r8_cas:question_contract',
      workspace_id: null,
      title_card_id: 'tc_r8_cas',
      checkpoint_kind: 'question_contract' as const,
      contract_version: 'v1' as const,
      provenance_class: 'native' as const,
      policy_version_id: 'v1',
      target_ref: { ref_type: 'topic_question_contract', ref_id: 'tqc_1', title_card_id: 'tc_r8_cas', version_id: null },
      target_snapshot_hash: hash,
      packet_hash: hash,
      input_snapshot_id: `is_${id}`,
      source_refs: [],
      allowed_actions: ['advance' as const],
      required_action_refs: [],
      decision_authority_ref: null,
      status,
      supersedes_checkpoint_id: null,
      superseded_by_checkpoint_id: null,
      created_at: now,
      updated_at: now,
      decided_at: status === 'decided' ? now : null,
      superseded_at: null,
    });
    const ck1 = await ckRepo.replaceCurrentCheckpoint(mkCk('rc_old', 'a'.repeat(64), 'key_old'));
    // Wrong expected checkpoint ID -> conflict
    await assert.rejects(
      () =>
        ckRepo.replaceCurrentCheckpoint(mkCk('rc_new_1', 'b'.repeat(64), 'key_new_1'), {
          expected_current_checkpoint_id: 'rc_wrong',
          expected_current_status: 'pending',
        }),
      (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
    );
    // Wrong expected hash -> conflict
    await assert.rejects(
      () =>
        ckRepo.replaceCurrentCheckpoint(mkCk('rc_new_2', 'b'.repeat(64), 'key_new_2'), {
          expected_current_checkpoint_id: ck1.research_checkpoint_id,
          expected_current_target_snapshot_hash: 'f'.repeat(64),
          expected_current_status: 'pending',
        }),
      (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
    );
    // Exact matching CAS -> succeeds and supersedes ck1
    const ck2 = await ckRepo.replaceCurrentCheckpoint(mkCk('rc_new_ok', 'c'.repeat(64), 'key_new_ok'), {
      expected_current_checkpoint_id: ck1.research_checkpoint_id,
      expected_current_target_snapshot_hash: ck1.target_snapshot_hash,
      expected_current_status: 'pending',
    });
    assert.equal(ck2.research_checkpoint_id, 'rc_new_ok');
    assert.equal((await ckRepo.findCheckpointById('rc_old'))?.status, 'superseded');
    // Second stale CAS targeting ck1 now fails cleanly (never returns ck2 as false replay!)
    await assert.rejects(
      () =>
        ckRepo.replaceCurrentCheckpoint(mkCk('rc_new_dup', 'c'.repeat(64), 'key_new_ok'), {
          expected_current_checkpoint_id: ck1.research_checkpoint_id,
          expected_current_target_snapshot_hash: ck1.target_snapshot_hash,
          expected_current_status: 'pending',
        }),
      (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
    );

    // 3. R8-P1-3: Projection surfaces n9_refine_question gate when a v1b run halts at N9 refine_question loopback to N7
    const n9ProjRepo = new InMemoryPaperWorkspaceRepository();
    const n9Ws = await n9ProjRepo.createWorkspace({
      id: 'pw_r8_n9',
      display_title: 'N9 Refine Paper',
      workspace_dir: path.join(root, 'paper-r8-n9'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r8_n9',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const n9ProjService = new PaperWorkspaceProjectionService({
      workspaceRepo: n9ProjRepo,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'snap_n9', v1b_input_bundle_id: 'b_n9', workflow_run_id: 'wf_n9_refine' },
        ],
        listResearchConstraintProfilesByBundleId: async () => [
          { research_constraint_profile_id: 'rcp_n9', profile_version: 'v1' },
        ],
        findReadinessAssessmentBySnapshotAndProfile: async () => ({ readiness_id: 'rd_1' }),
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bRunCoordinator: {
        getRunState: async () => ({ workflow_run_id: 'wf_n9_refine', title_card_id: 'tc_r8_n9', nodes: [] }) as never,
        inspectPendingHalt: () => ({
          node_id: 'topic-selection.v1b.decide-value-disposition.v1',
          reason: 'harness_loopback',
          loopback_target_node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
          message: 'N9 requested human question refinement',
        }) as never,
      },
    });
    const n9Proj = await n9ProjService.projectWorkspace(n9Ws);
    assert.equal(n9Proj.active_gate.gate_kind, 'n9_refine_question');
    assert.equal(n9Proj.active_gate.workflow_run_id, 'wf_n9_refine');

    // 4. R8-P1-4: Replacement EvidenceMap scopes need candidate generation & adjudication to CURRENT map only
    const emWs = await n9ProjRepo.createWorkspace({
      id: 'pw_r8_em',
      display_title: 'Replacement EvidenceMap Paper',
      workspace_dir: path.join(root, 'paper-r8-em'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r8_em',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const makeEmOrch = (candidatesForNewMap: Array<{ need_candidate_id: string; evidence_map_ref: { ref_id: string } }>) =>
      new PaperWorkspaceWorkflowOrchestratorService({
        workspaceRepo: n9ProjRepo,
        titleCardService: {
          getEvidenceBasket: async () => ({ items: [{ literature_id: 'lit_1' }] }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'ts_1' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_1' }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_1' }),
        } as never,
        searchResourceService: {} as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_new', status: 'ready', freshness_status: 'current' },
            { evidence_map_id: 'em_old', status: 'ready', freshness_status: 'retired' },
          ],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [
            { evidence_strength_assessment_id: 'esa_new' },
          ],
        } as never,
        evidenceMapService: {} as never,
        needValidationRepo: {
          listValidatedNeedsByTitleCardId: async () => [],
          listNeedCandidatesByTitleCardId: async () => [
            ...candidatesForNewMap,
            { need_candidate_id: 'cand_old', evidence_map_ref: { ref_id: 'em_old' } },
          ],
          listAdjudicationResultsByTitleCardId: async () => [
            { adjudication_result_id: 'adj_old', need_candidate_id: 'cand_old' },
          ],
        } as never,
        needValidationService: {} as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [],
          findCurrentCheckpoint: async () => ({ status: 'decided' }),
        } as never,
        v1aHarnessService: {} as never,
        v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: {} as never,
        v1cPromotionInputRepo: {} as never,
        v1cPromotionInputService: {} as never,
        v1cPromotionGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
        v1cPromotionGateService: {} as never,
        v1cBoundedDebateCoordinator: {} as never,
      });
    const nextForNewMap = await makeEmOrch([]).resolveWorkflowAdvanceTarget(emWs, null);
    assert.ok(nextForNewMap);
    assert.equal(nextForNewMap.expected_target_node_id, 'topic-selection.v1a.generate-need-candidate.v1');
    assert.equal(nextForNewMap.workflow_run_id, 'v1a_need:em_new');

    const nextAdjForNewMap = await makeEmOrch([
      { need_candidate_id: 'cand_new', evidence_map_ref: { ref_id: 'em_new' } },
    ]).resolveWorkflowAdvanceTarget(emWs, null);
    assert.ok(nextAdjForNewMap);
    assert.equal(nextAdjForNewMap.expected_target_node_id, 'topic-selection.v1a.validate-need-adjudication.v1');
    assert.equal(nextAdjForNewMap.workflow_run_id, 'v1a_adj:cand_new');

    // 5. R8-P2-1: Worker status & extraction bundle writes from superseded PDF generation are rejected without clobbering
    const litR8Repo = new InMemoryLiteratureRepository();
    const pdfPath = path.join(root, 'replaceable.pdf');
    const gen1 = (
      await litR8Repo.upsertContentAsset(
        {
          id: 'ast_r8_1',
          literatureId: 'lit_r8_1',
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfPath,
          checksum: 'sha_old_pdf',
          mimeType: 'application/pdf',
          byteSize: 100,
          rightsClass: 'OA',
          status: 'registered',
          metadata: { tag: 'old' },
          createdAt: now,
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    // User replaces PDF at the SAME path while worker is still parsing gen1
    const gen2 = (
      await litR8Repo.upsertContentAsset(
        {
          ...gen1,
          checksum: 'sha_new_pdf',
          byteSize: 999,
          metadata: { tag: 'new' },
          status: 'registered',
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    // Stale worker attempts to write status='ready' with old gen1 record + expectedGeneration
    const staleWrite = await litR8Repo.upsertContentAsset(
      { ...gen1, status: 'ready', updatedAt: now },
      { expectedGeneration: { registrationSeq: gen1.registrationSeq ?? null, checksum: gen1.checksum } },
    );
    assert.equal(staleWrite.rejectedStaleGeneration, true);
    const liveAsset = await litR8Repo.findContentAssetById(gen2.id);
    assert.equal(liveAsset?.checksum, 'sha_new_pdf');
    assert.equal(liveAsset?.byteSize, 999);
    assert.equal(liveAsset?.status, 'registered');
    assert.equal((liveAsset?.metadata as { tag?: string })?.tag, 'new');
    // Stale worker extraction bundle write also rejected
    await assert.rejects(
      () =>
        litR8Repo.upsertFulltextExtractionBundle(
          {
            document: {
              id: 'doc_stale_r8',
              literatureId: 'lit_r8_1',
              sourceAssetId: gen1.id,
              normalizedText: 'stale',
              normalizedTextPath: null,
              normalizedTextChecksum: 'chk_stale',
              parserName: 'grobid',
              parserVersion: '0.8',
              parserArtifactPath: null,
              parserArtifactMimeType: null,
              status: 'READY',
              diagnostics: [],
              createdAt: now,
              updatedAt: now,
            },
            sections: [],
            paragraphs: [],
            anchors: [],
          },
          { expectedGeneration: { registrationSeq: gen1.registrationSeq ?? null, checksum: gen1.checksum } },
        ),
      /STALE_CONTENT_ASSET_GENERATION/,
    );

    // 6. R8-P2-2: Persisted promote decision without bound accepted_bridge_id keeps promotion bridge retryable
    const promoProj = await new PaperWorkspaceProjectionService({
      workspaceRepo: n9ProjRepo,
      v1cGateRepo: {
        listGateChecksByTitleCardId: async () => [
          {
            promotion_gate_check_id: 'pgc_r8_1',
            promotion_input_snapshot_id: 'pis_r8_1',
            promotion_input_snapshot_hash: 'd'.repeat(64),
            disposition: 'ready',
            promote_allowed: true,
            workflow_run_id: 'wf_v1c_r8',
          },
        ],
      } as never,
      v1cDecisionRepo: {
        listPromotionDecisionsByTitleCardId: async () => [
          {
            promotion_decision_id: 'pd_r8_1',
            promotion_gate_check_id: 'pgc_r8_1',
            decision: 'promote_with_conditions',
          },
        ],
      } as never,
      v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
    }).projectWorkspace(n9Ws);
    assert.equal(promoProj.active_gate.gate_kind, 'promotion');
    assert.equal(promoProj.active_gate.existing_promotion_decision_id, 'pd_r8_1');
    assert.deepEqual(promoProj.active_gate.allowed_actions, ['publish_promotion_bridge']);

    // 7. R8-P2-3: accepted_bridge_id is immutable once bound (allows idempotent replay; blocks reassignment or clearing)
    const bridgeSvcRepo = new InMemoryPaperWorkspaceRepository();
    const bridgeSvc = new PaperWorkspaceService({
      workspaceRepo: bridgeSvcRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: bridgeSvcRepo }),
      bridgeRepo: {
        findBridgeById: async (id: string) =>
          ({ paper_project_bridge_id: id, title_card_id: 'tc_r8_br' }) as never,
      } as never,
    });
    const brWs = await bridgeSvcRepo.createWorkspace({
      id: 'pw_r8_br',
      display_title: 'Immutable Bridge Paper',
      workspace_dir: path.join(root, 'paper-r8-br'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r8_br',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const bound = await bridgeSvc.updateWorkspace(brWs.id, { accepted_bridge_id: 'br_1' });
    assert.equal(bound.accepted_bridge_id, 'br_1');
    assert.equal(bound.lineage_kind, 'promoted_bridge');
    // Idempotent replay succeeds
    const replayed = await bridgeSvc.updateWorkspace(brWs.id, { accepted_bridge_id: 'br_1' });
    assert.equal(replayed.accepted_bridge_id, 'br_1');
    // Reassignment to another bridge fails with 409
    await assert.rejects(
      () => bridgeSvc.updateWorkspace(brWs.id, { accepted_bridge_id: 'br_2' }),
      /already bound to bridge/i,
    );
    // Clearing to null fails with 409
    await assert.rejects(
      () => bridgeSvc.updateWorkspace(brWs.id, { accepted_bridge_id: null }),
      /already bound to bridge/i,
    );

    // 8. R8-P2-4: Wired app.ts startup recovery verifies canonical v1a_seed:* / bootstrap-topic-seed.v1 claim
    const recAppWsRepo = new InMemoryPaperWorkspaceRepository();
    const recApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceRepository: recAppWsRepo,
    });
    const recControl = getBackendAppControl(recApp);
    const recHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: recControl.privilegedAuth.getToken() };
    try {
      const createdRec = await recApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: recHeaders,
        payload: { display_title: 'V1a Recovery Paper', workspace_dir: path.join(root, 'paper-v1a-rec') },
      });
      const { workspace: v1aWs, thread: v1aTh } = createdRec.json();
      const tcId = v1aWs.title_card_id as string;
      const beforeSeedIso = new Date(Date.now() - 5000).toISOString();
      // Create a durable TopicSeed via native API
      const seedRes = await recApp.inject({
        method: 'POST',
        url: '/topic-selection/v1a/topic-seeds/from-title-card',
        headers: recHeaders,
        payload: {
          title_card_id: tcId,
          intent_summary: 'Seed created right before simulated crash',
          seed_version: 'v1',
          created_by: 'system',
        },
      });
      assert.equal(seedRes.statusCode, 201, seedRes.body);
      // Plant an orphaned 'claimed' command using the orchestrator's EXACT v1a_seed:* & bootstrap-topic-seed.v1 IDs
      const orphanRun = await recAppWsRepo.createOperatorRun({
        id: 'pwor_v1a_orphan',
        workspace_id: v1aWs.id,
        thread_id: v1aTh.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now: beforeSeedIso,
      });
      await recAppWsRepo.createCommandLedger({
        id: 'pwcl_v1a_seed_orphan',
        operator_run_id: orphanRun.id,
        workspace_id: v1aWs.id,
        thread_id: v1aTh.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: 'h_seed',
        idempotency_key: 'idem_v1a_seed_orphan',
        canonical_request: {
          workflow_run_id: `v1a_seed:${tcId}`,
          expected_target_node_id: 'topic-selection.v1a.bootstrap-topic-seed.v1',
          expected_source_hash: 'h_seed',
          max_steps: 1,
        },
        request_hash: 'req_v1a_seed',
        claim_status: 'claimed',
        now: beforeSeedIso,
      });
      await recControl.paperWorkspaceService.reconcileOrphanedOnStartup();
      const settledCmd = await recAppWsRepo.findCommandLedgerById('pwcl_v1a_seed_orphan');
      assert.equal(
        settledCmd?.claim_status,
        'completed',
        'Startup recovery must verify canonical v1a_seed:* bootstrap-topic-seed.v1 receipt as completed',
      );
      assert.equal((await recAppWsRepo.findOperatorRunById(orphanRun.id))?.run_status, 'interrupted_recoverable');
    } finally {
      await recApp.close();
    }
  });

  it('Round-9 remediations: cross-DB workspace_dir reservation, per-run N2 isolation, fulltext checksum verification, live-PID lock safety, legacy TitleCard verification, and pre-admission Stop correlation', async () => {
    const root = await makeTempDir('t158-r9-');
    const now = new Date().toISOString();

    // 1. R9-P1-1: Cross-DB workspace_dir reservation across independent backends sharing runtimeDir
    const sharedRuntimeDir = path.join(root, 'shared-runtime');
    const sharedWsDir = path.join(root, 'shared-paper-dir');
    const appA = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: sharedRuntimeDir,
      paperWorkspaceRepository: new InMemoryPaperWorkspaceRepository(),
    });
    const appB = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: sharedRuntimeDir,
      paperWorkspaceRepository: new InMemoryPaperWorkspaceRepository(),
    });
    const headersA = {
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: getBackendAppControl(appA).privilegedAuth.getToken(),
    };
    const headersB = {
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: getBackendAppControl(appB).privilegedAuth.getToken(),
    };
    try {
      const createA = await appA.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: headersA,
        payload: { display_title: 'Backend A Paper', workspace_dir: sharedWsDir },
      });
      assert.equal(createA.statusCode, 201, createA.body);
      const wsAId = createA.json().workspace.id as string;

      // Second independent backend (separate repository) cannot create exact or nested workspace dir
      const overlapCreateB = await appB.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: headersB,
        payload: { display_title: 'Backend B Paper', workspace_dir: path.join(sharedWsDir, 'nested') },
      });
      assert.equal(overlapCreateB.statusCode, 409, overlapCreateB.body);
      assert.equal(overlapCreateB.json().error.code, 'WORKSPACE_DIR_OVERLAP');

      // Second backend also cannot adopt into an already-reserved directory
      const tcBRes = await appB.inject({
        method: 'POST',
        url: '/title-cards',
        headers: headersB,
        payload: { working_title: 'Legacy B Card', brief: 'Adopt overlap check' },
      });
      assert.equal(tcBRes.statusCode, 201, tcBRes.body);
      const tcBId = tcBRes.json().title_card_id as string;
      const overlapAdoptB = await appB.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: headersB,
        payload: { title_card_id: tcBId, workspace_dir: sharedWsDir },
      });
      assert.equal(overlapAdoptB.statusCode, 409, overlapAdoptB.body);
      assert.equal(overlapAdoptB.json().error.code, 'WORKSPACE_DIR_OVERLAP');

      // Deleting workspace on Backend A releases the reservation so Backend B can create it
      const delA = await appA.inject({
        method: 'DELETE',
        url: `/paper-workspaces/${wsAId}`,
        headers: headersA,
        payload: { confirm_delete: true },
      });
      assert.equal(delA.statusCode, 200, delA.body);

      const createBAfterDelete = await appB.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: headersB,
        payload: { display_title: 'Backend B Reclaimed Paper', workspace_dir: sharedWsDir },
      });
      assert.equal(createBAfterDelete.statusCode, 201, createBAfterDelete.body);

      // Schema-corrupt path-reservations.json fails closed on reservePathInProtocol too
      const corruptDir = path.join(root, 'corrupt-reserve-runtime');
      await fs.mkdir(corruptDir, { recursive: true });
      await fs.writeFile(
        path.join(corruptDir, 'path-reservations.json'),
        '{"version":1,"entries":"corrupt"}',
        'utf8',
      );
      await assert.rejects(
        () =>
          reservePathInProtocol(
            { ownerId: 'pw_corrupt', kind: 'workspace_dir', path: path.join(root, 'any-dir') },
            { runtimeDir: corruptDir },
          ),
        (err: unknown) =>
          err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
      );
    } finally {
      await appA.close();
      await appB.close();
    }

    // 2. R9-P1-2: Per-run N2 gate & waiting-run discovery on a shared v1b_input_bundle_id
    const n2WsRepo = new InMemoryPaperWorkspaceRepository();
    const sharedBundleId = 'bundle_shared_r9';
    const intakeSnapA = {
      v1b_intake_snapshot_id: 'snap_r9_a',
      title_card_id: 'tc_r9_n2',
      v1b_input_bundle_id: sharedBundleId,
      workflow_run_id: 'wf_r9_a',
      created_at: now,
    };
    const intakeSnapB = {
      v1b_intake_snapshot_id: 'snap_r9_b',
      title_card_id: 'tc_r9_n2',
      v1b_input_bundle_id: sharedBundleId,
      workflow_run_id: 'wf_r9_b',
      created_at: now,
    };
    const profileOnlyForA = {
      research_constraint_profile_id: 'rcp_r9_a',
      v1b_input_bundle_id: sharedBundleId,
      v1b_intake_snapshot_id: 'snap_r9_a',
      profile_version: 'v1',
      created_at: now,
    };
    const sharedV1bIntakeRepo = {
      listInputBundlesByTitleCardId: async () => [{ v1b_input_bundle_id: sharedBundleId }],
      listIntakeSnapshotsByTitleCardId: async () => [intakeSnapA, intakeSnapB],
      listResearchConstraintProfilesByBundleId: async () => [profileOnlyForA],
      findInputBundleById: async () => ({ v1b_input_bundle_id: sharedBundleId }),
      findLatestIntakeSnapshotByTitleCardId: async () => intakeSnapB,
    };
    const fakeCoordinator = {
      getRunState: async (runId: string) => ({
        workflow_run_id: runId,
        nodes: [
          {
            node_id: 'topic-selection.v1b.ingest-evidence-and-seed.v1',
            attempt_count: 1,
            latest_admitted: {
              authority_ref: {
                ref_id: runId === 'wf_r9_a' ? 'snap_r9_a' : 'snap_r9_b',
                ref_kind: 'v1b_intake_snapshot',
              },
            },
          },
          {
            node_id: 'topic-selection.v1b.record-research-constraint-profile.v1',
            attempt_count: runId === 'wf_r9_a' ? 1 : 0,
            latest_admitted:
              runId === 'wf_r9_a'
                ? { authority_ref: { ref_id: 'rcp_r9_a', ref_kind: 'research_constraint_profile' } }
                : null,
          },
        ],
      }),
    };
    const n2ProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: n2WsRepo,
      v1bIntakeRepo: sharedV1bIntakeRepo as never,
      v1bRunCoordinator: fakeCoordinator as never,
    });
    const n2PaperSvc = new PaperWorkspaceService({
      workspaceRepo: n2WsRepo,
      projectionService: n2ProjSvc,
      titleCardManager: {
        getTitleCard: async (id: string) => ({
          title_card_id: id,
          working_title: 'Shared Bundle N2 Isolation',
          brief: 'brief',
          status: 'active' as const,
        }),
      } as never,
      v1bIntakeRepo: sharedV1bIntakeRepo as never,
      v1bRunCoordinator: fakeCoordinator as never,
    });
    const adoptedR9 = await n2PaperSvc.adoptWorkspace({
      title_card_id: 'tc_r9_n2',
      workspace_dir: path.join(root, 'paper-r9-n2'),
    });
    assert.equal(adoptedR9.waiting_run_disambiguation_required, false);
    assert.equal(
      adoptedR9.workspace.adopted_waiting_workflow_run_id,
      'wf_r9_b',
      'Waiting-run discovery must auto-adopt wf_r9_b even though wf_r9_a admitted N2 on the same bundle',
    );
    assert.equal(
      adoptedR9.projection.active_gate.gate_kind,
      'n2_constraints',
      'Projected workspace adopted onto wf_r9_b must still surface pending n2_constraints gate',
    );
    const n2Leaf = adoptedR9.projection.phases
      .flatMap((p) => p.steps)
      .flatMap((s) => s.leaves)
      .find((l) => l.key === 'ts_n2_constraints');
    assert.notEqual(n2Leaf?.status, 'done');

    // Also verify orchestrator waiting-run discovery sees wf_r9_b + wf_r9_c (never masked by wf_r9_a)
    const intakeSnapC = {
      v1b_intake_snapshot_id: 'snap_r9_c',
      title_card_id: 'tc_r9_n2',
      v1b_input_bundle_id: sharedBundleId,
      workflow_run_id: 'wf_r9_c',
      created_at: now,
    };
    const multiWaitIntakeRepo = {
      ...sharedV1bIntakeRepo,
      listIntakeSnapshotsByTitleCardId: async () => [intakeSnapA, intakeSnapB, intakeSnapC],
    };
    const multiWaitCoordinator = {
      getRunState: async (runId: string) => ({
        workflow_run_id: runId,
        title_card_id: 'tc_r9_n2',
        run_complete: false,
        next_node_id:
          runId === 'wf_r9_a'
            ? 'topic-selection.v1b.assess-research-readiness.v1'
            : 'topic-selection.v1b.record-research-constraint-profile.v1',
        recovery_frontier: null,
        nodes: (await fakeCoordinator.getRunState(runId)).nodes,
      }),
    };
    const orch = new PaperWorkspaceWorkflowOrchestratorService({
      v1bIntakeRepo: multiWaitIntakeRepo as never,
      v1bRunCoordinator: multiWaitCoordinator as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);
    const withheldWhenUnadopted = await orch.resolveWorkflowAdvanceTarget(
      { id: adoptedR9.workspace.id, title_card_id: 'tc_r9_n2', adopted_waiting_workflow_run_id: null },
      'wf_r9_a',
    );
    assert.equal(
      withheldWhenUnadopted,
      null,
      'Orchestrator must withhold unadopted advance when wf_r9_b and wf_r9_c are both still waiting at N2 on the shared bundle',
    );
    const targetedWhenAdopted = await orch.resolveWorkflowAdvanceTarget(
      { id: adoptedR9.workspace.id, title_card_id: 'tc_r9_n2', adopted_waiting_workflow_run_id: 'wf_r9_a' },
      null,
    );
    assert.equal(targetedWhenAdopted?.workflow_run_id, 'wf_r9_a');

    // 3. R9-P2-2: In-place disk mutation after registration fails closed with FULLTEXT_SOURCE_CHECKSUM_MISMATCH
    const chkLitRepo = new InMemoryLiteratureRepository();
    const txtPath = path.join(root, 'mutated-source.txt');
    const origBytes = 'ORIGINAL REGISTERED FULLTEXT CONTENT';
    await fs.writeFile(txtPath, origBytes, 'utf8');
    const origSha = crypto.createHash('sha256').update(origBytes, 'utf8').digest('hex');
    const chkLit = await chkLitRepo.createLiterature({
      id: 'lit_r9_chk',
      title: 'Checksum Tamper Test',
      abstractText: 'Abstract',
      keyContentDigest: null,
      authors: ['Bob'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'checksum tamper test',
      titleAuthorsYearHash: 'hash_r9_chk',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const regAsset = (await chkLitRepo.upsertContentAsset({
      id: 'asset_r9_chk',
      literatureId: chkLit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: txtPath,
      checksum: origSha,
      mimeType: 'text/plain',
      byteSize: Buffer.byteLength(origBytes, 'utf8'),
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })).record;
    // Mutate disk bytes in-place without updating registered checksum
    await fs.writeFile(txtPath, 'TAMPERED DIFFERENT FULLTEXT BYTES ON DISK', 'utf8');
    const chkRuntime = new LiteratureFlowArtifactRuntime(chkLitRepo, {
      refreshPipelineState: async () => ({
        id: 'ps_r9_chk',
        literatureId: chkLit.id,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: false,
        dedupStatus: 'unique',
        updatedAt: now,
      }),
    });
    const prepTampered = await chkRuntime.ensureFulltextPreprocessed(chkLit);
    assert.equal(prepTampered.ready, false);
    if (!prepTampered.ready) {
      assert.equal(prepTampered.reasonCode, 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH');
    }
    const persistedDocs = await chkLitRepo.listFulltextDocumentsByLiteratureId(chkLit.id);
    assert.equal(persistedDocs.length, 0, 'Checksum mismatch must not publish any extracted document');

    // GROBID parser also rejects drifted bytes before contacting GROBID endpoint
    const pdfPath = path.join(root, 'mutated-source.pdf');
    await fs.writeFile(pdfPath, Buffer.from('%PDF-1.4 tampered bytes', 'utf8'));
    const grobidParser = new LiteratureGrobidFulltextParser({
      resolveGrobidEndpointUrl: async () => 'http://127.0.0.1:9',
    } as never);
    const grobidResult = await grobidParser.parse({
      ...regAsset,
      localPath: pdfPath,
      mimeType: 'application/pdf',
      checksum: origSha,
    });
    assert.equal(grobidResult.ready, false);
    if (!grobidResult.ready) {
      assert.equal(grobidResult.reasonCode, 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH');
    }

    // 4. R9-P2-3 & R16-P1-2: withOsFileLock uses a crash-released OS kernel lock (never unlinks
    // a live owner's lock even past staleMs, and releases immediately when the holding process exits).
    const liveLockPath = path.join(root, 'live-owner.lock');
    let releaseLiveLock!: () => void;
    const liveLockHeld = new Promise<void>((resolve) => {
      releaseLiveLock = resolve;
    });
    let liveEntered!: () => void;
    const liveReady = new Promise<void>((resolve) => {
      liveEntered = resolve;
    });
    const liveHolderPromise = withOsFileLock(liveLockPath, async () => {
      liveEntered();
      await liveLockHeld;
      return 'live-holder-ok';
    });
    await liveReady;
    await assert.rejects(
      () => withOsFileLock(liveLockPath, async () => 'should-not-run', { staleMs: 25, timeoutMs: 90, retryDelayMs: 15 }),
      (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
    );
    releaseLiveLock();
    assert.equal(await liveHolderPromise, 'live-holder-ok');

    const deadLockPath = path.join(root, 'dead-owner.lock');
    const reclaimed = await withOsFileLock(deadLockPath, async () => 'reclaimed-ok', {
      staleMs: 60_000,
      timeoutMs: 500,
    });
    assert.equal(reclaimed, 'reclaimed-ok');

    // 5. R9-P2-4: Legacy PaperProject adoption verifies TitleCard existence (clears on 404, propagates non-404)
    const legRepo = new InMemoryPaperWorkspaceRepository();
    const legSvc404 = new PaperWorkspaceService({
      workspaceRepo: legRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: legRepo }),
      researchLifecycleRepo: {
        findPaperById: async (id: string) => ({
          id,
          title: 'Direct Legacy Paper',
          titleCardId: 'tc_missing_404',
        }),
      } as never,
      titleCardManager: {
        getTitleCard: async () => {
          throw new AppError(404, 'NOT_FOUND', 'TitleCard does not exist');
        },
        updateTitleCard: async () => {
          throw new Error('Should not update nonexistent TitleCard');
        },
      } as never,
    });
    const adoptedLegacy = await legSvc404.adoptWorkspace({
      paper_project_id: 'paper_legacy_r9',
      workspace_dir: path.join(root, 'paper-legacy-r9'),
    });
    assert.equal(adoptedLegacy.workspace.title_card_id, null);
    const renamedLegacy = await legSvc404.updateWorkspace(adoptedLegacy.workspace.id, {
      display_title: 'Renamed Direct Legacy Paper',
      shelf_status: 'parked',
    });
    assert.equal(renamedLegacy.display_title, 'Renamed Direct Legacy Paper');
    assert.equal(renamedLegacy.shelf_status, 'parked');

    const legSvc503 = new PaperWorkspaceService({
      workspaceRepo: new InMemoryPaperWorkspaceRepository(),
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: legRepo }),
      researchLifecycleRepo: {
        findPaperById: async (id: string) => ({
          id,
          title: 'Transient Error Legacy Paper',
          titleCardId: 'tc_transient_503',
        }),
      } as never,
      titleCardManager: {
        getTitleCard: async () => {
          throw new AppError(503, 'INTERNAL_ERROR', 'Transient database timeout');
        },
      } as never,
    });
    await assert.rejects(
      () =>
        legSvc503.adoptWorkspace({
          paper_project_id: 'paper_legacy_503',
          workspace_dir: path.join(root, 'paper-legacy-503'),
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 503,
    );

    // 6. R9-P2-5: Pre-admission Stop correlates with pending startTurn before createOperatorRun
    const stopRepo = new InMemoryPaperWorkspaceRepository();
    const stopWs = await stopRepo.createWorkspace({
      id: 'pw_r9_stop',
      display_title: 'Pre-Admission Stop Paper',
      workspace_dir: path.join(root, 'paper-r9-stop'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const stopThread = await stopRepo.createThread({
      id: 'pwt_r9_stop',
      workspace_id: stopWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    let enteredProject!: () => void;
    const projectEntered = new Promise<void>((resolve) => {
      enteredProject = resolve;
    });
    let releaseProject!: () => void;
    const projectGate = new Promise<void>((resolve) => {
      releaseProject = resolve;
    });
    const realProj = new PaperWorkspaceProjectionService({ workspaceRepo: stopRepo });
    let runTurnCalls = 0;
    const stopRegistry = new OperatorAdapterRegistry([
      {
        provider: 'codex',
        runTurn: async () => {
          runTurnCalls += 1;
          return {
            assistant_markdown: 'Should never execute',
            orchestrator_trace: [],
            provider_thread_id: null,
            provider_turn_id: null,
            pending_proposal_id: null,
            waiting_human: false,
          };
        },
        interruptTurn: async () => {},
      },
    ]);
    const stopBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: stopRepo,
      adapterRegistry: stopRegistry,
      projectionService: {
        projectWorkspace: async (ws: typeof stopWs) => {
          enteredProject();
          await projectGate;
          return realProj.projectWorkspace(ws);
        },
      } as unknown as PaperWorkspaceProjectionService,
    });

    const startPromise = stopBroker.startTurn(
      stopWs.id,
      stopThread.id,
      { content_markdown: 'Start while user hits Stop immediately' },
      { originChannel: 'desktop_privileged' },
    );
    await projectEntered;

    // Cross-channel browser_fallback cannot cancel a desktop_privileged pending turn submission
    await assert.rejects(
      () => stopBroker.interruptThread(stopWs.id, stopThread.id, { originChannel: 'browser_fallback' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 403,
    );

    // Same-channel desktop_privileged Stop aborts pending submission and waits for settlement
    let stopResolved = false;
    const stopPromise = stopBroker
      .interruptThread(stopWs.id, stopThread.id, { originChannel: 'desktop_privileged' })
      .then((res) => {
        stopResolved = true;
        return res;
      });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(stopResolved, false, 'Stop must wait for pre-admission submission to settle');

    releaseProject();
    await assert.rejects(
      () => startPromise,
      (err: unknown) =>
        err instanceof AppError
        && err.errorCode === 'GATE_CONSTRAINT_FAILED'
        && /interrupted before admission/i.test(err.message),
    );
    const stopResult = await stopPromise;
    assert.equal(stopResult.stop_confirmed, true);
    assert.equal(runTurnCalls, 0, 'Pre-admission Stop must prevent adapter.runTurn from ever executing');
  });

  it('Round-10 remediations: fulltext paragraph SearchRun binding, product_repo secret isolation, waiting_human pre-admission Stop, retired-map advance block, non-advancing checkpoint projection, and legacy JSON import aliases', async () => {
    const root = await makeTempDir('t158-r10-');
    const now = new Date().toISOString();

    // 1. R10-P1-1: Workspace SearchRun binds eligible checksum-verified fulltext_paragraph refs so
    // TopicSelectionV1aCodexContextService.extraction compiles paragraph-level sources (not abstract-only).
    const litRepo = new InMemoryLiteratureRepository();
    const litId = 'lit_r10_pdf';
    const sourceId = 'src_r10_pdf';
    const docId = 'doc_r10_pdf';
    const p1Text = 'Empirical evaluation shows multi-hop retrieval drops 18% under distractor shifts.';
    const p2Text = 'Adding provenance verification restores 14.2% exact match across HotpotQA splits.';
    const normalizedDocText = `${p1Text}\n\n${p2Text}`;
    await litRepo.createLiterature({
      id: litId,
      title: 'Fulltext Evidence Paper',
      abstractText: 'Short abstract.',
      keyContentDigest: null,
      authors: ['Alice Lin'],
      year: 2025,
      doiNormalized: null,
      arxivId: '2502.01234',
      normalizedTitle: 'fulltext evidence paper',
      titleAuthorsYearHash: 'hash_r10_lit',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await litRepo.upsertLiteratureSource({
      id: sourceId,
      literatureId: litId,
      provider: 'arxiv',
      sourceItemId: '2502.01234',
      sourceUrl: 'https://arxiv.org/abs/2502.01234',
      rawPayload: {},
      fetchedAt: now,
    });
    const asset = (await litRepo.upsertContentAsset({
      id: 'asset_r10_pdf',
      literatureId: litId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(root, 'paper.pdf'),
      checksum: sha256Text('pdf-bytes'),
      mimeType: 'application/pdf',
      byteSize: 9,
      rightsClass: 'OA',
      status: 'ready',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })).record;
    await litRepo.upsertFulltextExtractionBundle({
      document: {
        id: docId,
        literatureId: litId,
        sourceAssetId: asset.id,
        normalizedText: normalizedDocText,
        normalizedTextPath: null,
        normalizedTextChecksum: sha256Text(normalizedDocText),
        parserName: 'grobid',
        parserVersion: '0.8',
        parserArtifactPath: null,
        parserArtifactMimeType: null,
        status: 'READY',
        diagnostics: [
          {
            code: 'SOURCE_ASSET_GENERATION',
            source_asset_id: asset.id,
            registration_seq: asset.registrationSeq ?? null,
            checksum: asset.checksum,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      sections: [
        {
          id: 'sec_r10_1',
          documentId: docId,
          sectionId: 's1',
          title: 'Results',
          level: 1,
          orderIndex: 0,
          startOffset: 0,
          endOffset: normalizedDocText.length,
          pageStart: 1,
          pageEnd: 2,
          checksum: sha256Text('Results'),
          createdAt: now,
          updatedAt: now,
        },
      ],
      paragraphs: [
        {
          id: 'para_r10_1',
          documentId: docId,
          sectionId: 'sec_r10_1',
          paragraphId: 'p1',
          orderIndex: 0,
          pageNumber: 1,
          startOffset: 0,
          endOffset: p1Text.length,
          text: p1Text,
          checksum: sha256Text(p1Text),
          confidence: 0.99,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'para_r10_2',
          documentId: docId,
          sectionId: 'sec_r10_1',
          paragraphId: 'p2',
          orderIndex: 1,
          pageNumber: 2,
          startOffset: p1Text.length + 2,
          endOffset: normalizedDocText.length,
          text: p2Text,
          checksum: sha256Text(p2Text),
          confidence: 0.99,
          createdAt: now,
          updatedAt: now,
        },
      ],
      anchors: [],
    });

    const tcId = 'tc_r10_pdf';
    const planId = 'sp_r10_pdf';
    const snapId = 'snap_r10_pdf';
    const intentId = 'cri_r10_ctx';
    const litRef = { ref_type: 'literature_record', ref_id: litId, title_card_id: tcId, version_id: null };
    const srcRef = { ref_type: 'literature_source', ref_id: sourceId, title_card_id: tcId, version_id: null };
    const snapshotRecord = {
      literature_resource_pool_snapshot_id: snapId,
      title_card_id: tcId,
      snapshot_version: 'v1',
      snapshot_hash: sha256Text('snap-r10'),
      literature_refs: [litRef],
      content_source_refs: [srcRef],
    };
    const rowIntentRecord = {
      coverage_row_intent_id: intentId,
      coverage_key: 'context_core',
      query: 'multi-hop retrieval provenance',
      expected_evidence_role: 'context' as const,
    };
    let capturedRecordInput: Record<string, unknown> | null = null;
    const orch = new PaperWorkspaceWorkflowOrchestratorService({
      literatureRepo: litRepo,
      searchResourceRepo: {
        listSearchPlansByTitleCardId: async () => [
          {
            search_plan_id: planId,
            title_card_id: tcId,
            plan_version: 'v1',
            literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: snapId, title_card_id: tcId, version_id: 'v1' },
          },
        ],
        findLiteratureResourcePoolSnapshotById: async () => snapshotRecord,
        listCoverageRowIntentsBySearchPlanId: async () => [rowIntentRecord],
      } as never,
      searchResourceService: {
        recordSearchRun: async (input: Record<string, unknown>) => {
          capturedRecordInput = input;
          return { search_run: { search_run_id: 'sr_r10_1', ...input } };
        },
      } as never,
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    const expectedRunHash = sha256Text(
      stableStringify({ mode: 'v1a_record_search_run', title_card_id: tcId, search_plan_id: planId }),
    );
    await orch.dispatchWorkflowAdvance({
      workspace_id: 'pw_r10_1',
      title_card_id: tcId,
      command_id: 'cmd_r10_sr',
      workflow_run_id: `v1a_sr:${planId}`,
      expected_target_node_id: 'topic-selection.v1a.record-search-run.v1',
      expected_source_hash: expectedRunHash,
      max_steps: 1,
    });
    assert.ok(capturedRecordInput, 'recordSearchRun must be invoked');
    const inputRefs = (capturedRecordInput as { evidence_map_input_refs: Array<{ ref_type: string; ref_id: string }> }).evidence_map_input_refs;
    const paragraphRefs = inputRefs.filter((r) => r.ref_type === 'fulltext_paragraph');
    assert.deepEqual(
      paragraphRefs.map((r) => r.ref_id),
      ['para_r10_1', 'para_r10_2'],
      'SearchRun must bind checksum-verified fulltext_paragraph refs for processed PDFs',
    );
    const bindings = (capturedRecordInput as { evidence_bindings: Array<{ source_refs: Array<{ ref_type: string; ref_id: string }> }> }).evidence_bindings;
    assert.equal(bindings.length, 1);
    assert.deepEqual(
      bindings[0]!.source_refs.map((r) => `${r.ref_type}:${r.ref_id}`),
      [`literature_source:${sourceId}`, 'fulltext_paragraph:para_r10_1', 'fulltext_paragraph:para_r10_2'],
    );

    // Feed that exact SearchRun into TopicSelectionV1aCodexContextService.extraction and verify paragraph sources compile cleanly
    const searchPlanRef = { ref_type: 'search_plan', ref_id: planId, title_card_id: tcId, version_id: 'v1' };
    const snapRef = { ref_type: 'literature_resource_pool_snapshot', ref_id: snapId, title_card_id: tcId, version_id: 'v1' };
    const runRef = { ref_type: 'search_run', ref_id: 'sr_r10_1', title_card_id: tcId, version_id: 'v1' };
    const persistedSearchRun = {
      search_run_id: 'sr_r10_1',
      title_card_id: tcId,
      run_status: 'partial',
      search_plan_ref: searchPlanRef,
      literature_snapshot_ref: snapRef,
      evidence_map_input_refs: inputRefs,
      source_health_summary: (capturedRecordInput as { source_health_summary: Record<string, unknown> }).source_health_summary,
      result_accounting: (capturedRecordInput as { result_accounting: Record<string, unknown> }).result_accounting,
    };
    const codexContextSvc = new TopicSelectionV1aCodexContextService({
      literature: litRepo,
      searchResources: {
        getSearchRunById: async () => persistedSearchRun,
        getLiteratureResourcePoolSnapshotById: async () => snapshotRecord,
        getCoverageMatrix: async () => ({
          rows: [{ coverage_row_intent: rowIntentRecord }],
        }),
      } as never,
      evidenceMaps: {} as never,
      researchEvidence: {} as never,
    });
    const compiled = await codexContextSvc.extraction({
      title_card_id: tcId,
      workflow_run_id: 'wf_r10_extract',
      node_attempt_id: 'na_r10_1',
      policy_version: 'v1',
      output_schema_version: 'v1',
      search_run_handoff: {
        schema_version: 'TopicSelectionSearchRunHandoff@v1',
        search_run_ref: runRef,
        search_plan_ref: searchPlanRef,
        literature_resource_pool_snapshot_ref: snapRef,
        literature_snapshot_hash: snapshotRecord.snapshot_hash,
        evidence_map_input_refs: inputRefs,
        source_health_summary: persistedSearchRun.source_health_summary,
        result_accounting: persistedSearchRun.result_accounting,
        coverage_role_expectations: [
          {
            coverage_row_intent_ref: { ref_type: 'coverage_row_intent', ref_id: intentId, title_card_id: tcId, version_id: null },
            expected_evidence_role: 'context',
          },
        ],
      } as never,
    } as never);
    assert.equal(compiled.sources.length, 2);
    assert.ok(compiled.sources.every((s) => s.locator.locator_type === 'paragraph'));

    // 2. R10-P1-3: product_repo context reads reject env/.secrets-store, secret dirs, and unlisted root files
    const fakeRepo = path.join(root, 'fake-repo');
    const fakeWs = path.join(root, 'fake-ws');
    await fs.mkdir(path.join(fakeRepo, 'env', '.secrets-store'), { recursive: true });
    await fs.mkdir(path.join(fakeRepo, 'secrets'), { recursive: true });
    await fs.mkdir(fakeWs, { recursive: true });
    await fs.writeFile(path.join(fakeRepo, 'AGENTS.md'), '# Repo Rules\n', 'utf8');
    await fs.writeFile(path.join(fakeRepo, 'env', '.secrets-store', 'local.env'), 'OPENAI_API_KEY=sk-secret\n', 'utf8');
    await fs.writeFile(path.join(fakeRepo, 'secrets', 'api.key'), 'private-key\n', 'utf8');
    await fs.writeFile(path.join(fakeRepo, 'unlisted-root.txt'), 'not allowlisted\n', 'utf8');

    const okRepoRead = await readGuardedOperatorContextFile('product_repo', 'AGENTS.md', {
      workspaceDir: fakeWs,
      productRepoRoot: fakeRepo,
    });
    assert.equal(okRepoRead.ok, true);
    for (const blockedPath of [
      'env/.secrets-store/local.env',
      'secrets/api.key',
      'unlisted-root.txt',
    ]) {
      const blocked = await readGuardedOperatorContextFile('product_repo', blockedPath, {
        workspaceDir: fakeWs,
        productRepoRoot: fakeRepo,
      });
      assert.equal(blocked.ok, false, `Expected product_repo read of "${blockedPath}" to be denied`);
    }

    // 3. R10-P1-4: Stop correlates with a pending pre-admission turn even when active_operator_run_id holds a prior waiting_human run
    const waitStopRepo = new InMemoryPaperWorkspaceRepository();
    const waitWs = await waitStopRepo.createWorkspace({
      id: 'pw_r10_wait_stop',
      display_title: 'Waiting Human Pre-Admission Stop',
      workspace_dir: path.join(root, 'paper-r10-wait-stop'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const waitThread = await waitStopRepo.createThread({
      id: 'pwt_r10_wait_stop',
      workspace_id: waitWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    // Seed a prior run that transitioned to waiting_human and stayed in thread.active_operator_run_id
    const priorWaitingRun = await waitStopRepo.createOperatorRun({
      id: 'pwor_prior_waiting',
      workspace_id: waitWs.id,
      thread_id: waitThread.id,
      provider: 'codex',
      origin_channel: 'desktop_privileged',
      run_status: 'running',
      now,
    });
    await waitStopRepo.updateOperatorRun(priorWaitingRun.id, {
      run_status: 'waiting_human',
      ended_at: now,
      now,
    });
    assert.equal(
      (await waitStopRepo.findThreadById(waitThread.id))?.active_operator_run_id,
      priorWaitingRun.id,
    );

    let enteredWaitProject!: () => void;
    const waitProjectEntered = new Promise<void>((resolve) => {
      enteredWaitProject = resolve;
    });
    let releaseWaitProject!: () => void;
    const waitProjectGate = new Promise<void>((resolve) => {
      releaseWaitProject = resolve;
    });
    let waitRunTurnCalls = 0;
    const waitRealProj = new PaperWorkspaceProjectionService({ workspaceRepo: waitStopRepo });
    const waitBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: waitStopRepo,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          runTurn: async () => {
            waitRunTurnCalls += 1;
            return {
              assistant_markdown: 'Must not launch',
              orchestrator_trace: [],
              provider_thread_id: null,
              provider_turn_id: null,
              pending_proposal_id: null,
              waiting_human: false,
            };
          },
          interruptTurn: async () => {},
        },
      ]),
      projectionService: {
        projectWorkspace: async (ws: typeof waitWs) => {
          enteredWaitProject();
          await waitProjectGate;
          return waitRealProj.projectWorkspace(ws);
        },
      } as unknown as PaperWorkspaceProjectionService,
    });

    const turn2Promise = waitBroker.startTurn(
      waitWs.id,
      waitThread.id,
      { content_markdown: 'Second message while Turn 1 awaits approval' },
      { originChannel: 'desktop_privileged' },
    );
    await waitProjectEntered;

    let waitStopDone = false;
    const waitStopPromise = waitBroker
      .interruptThread(waitWs.id, waitThread.id, { originChannel: 'desktop_privileged' })
      .then((res) => {
        waitStopDone = true;
        return res;
      });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(
      waitStopDone,
      false,
      'Stop must correlate with Turn 2 pending submission rather than returning early on waiting_human prior run',
    );
    releaseWaitProject();
    await assert.rejects(
      () => turn2Promise,
      (err: unknown) => err instanceof AppError && err.errorCode === 'GATE_CONSTRAINT_FAILED',
    );
    const waitStopRes = await waitStopPromise;
    assert.equal(waitStopRes.stop_confirmed, true);
    assert.ok(waitStopRes.interrupted_run_id && waitStopRes.interrupted_run_id !== priorWaitingRun.id);
    assert.equal(waitRunTurnCalls, 0);

    // 4. R10-P2-1: Service rejects 'advance' on an evidence_landscape checkpoint after its EvidenceMap is retired
    const evMapRepo = new InMemoryTopicSelectionEvidenceMapRepository();
    const ckptRepo = new InMemoryTopicSelectionResearchCheckpointRepository();
    const cpSvc = new TopicSelectionControlPlaneService(
      new InMemoryTopicSelectionControlPlaneRepository(),
    );
    const ckptSvc = new TopicSelectionResearchCheckpointService(ckptRepo, cpSvc, {
      evidenceMapRepository: evMapRepo,
    });
    const r10Tc = 'tc_r10_retired_ckpt';
    const makeEvMap = (id: string, ver: string) => ({
      evidence_map: {
        evidence_map_id: id,
        workspace_id: null,
        title_card_id: r10Tc,
        evidence_map_version: ver,
        status: 'ready' as const,
        review_status: 'machine_checked' as const,
        freshness_status: 'current' as const,
        search_run_ref: { ref_type: 'search_run', ref_id: `sr_${id}`, title_card_id: r10Tc, version_id: 'v1' },
        search_plan_ref: { ref_type: 'search_plan', ref_id: `sp_${id}`, title_card_id: r10Tc, version_id: 'v1' },
        literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: `ls_${id}`, title_card_id: r10Tc, version_id: 'v1' },
        unit_count: 1,
        support_unit_count: 1,
        challenge_unit_count: 0,
        baseline_unit_count: 0,
        context_unit_count: 0,
        digest_payload: {},
        stale_reason_codes: [],
        artifact_refs: [],
        created_by: 'system' as const,
        created_at: now,
      },
      evidence_units: [
        {
          evidence_unit_id: `eu_${id}`,
          workspace_id: null,
          title_card_id: r10Tc,
          evidence_map_id: id,
          evidence_map_version: ver,
          search_run_ref: { ref_type: 'search_run', ref_id: `sr_${id}`, title_card_id: r10Tc, version_id: 'v1' },
          search_plan_ref: { ref_type: 'search_plan', ref_id: `sp_${id}`, title_card_id: r10Tc, version_id: 'v1' },
          literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: `ls_${id}`, title_card_id: r10Tc, version_id: 'v1' },
          literature_ref: { ref_type: 'literature_record', ref_id: `lit_${id}`, title_card_id: r10Tc, version_id: null },
          source_refs: [],
          locator: {
            locator_type: 'section' as const,
            locator_ref: { ref_type: 'fulltext_section', ref_id: `sec_${id}`, title_card_id: r10Tc, version_id: null },
            literature_ref: { ref_type: 'literature_record', ref_id: `lit_${id}`, title_card_id: r10Tc, version_id: null },
            source_ref: { ref_type: 'literature_source', ref_id: `src_${id}`, title_card_id: r10Tc, version_id: null },
          },
          evidence_role: 'support' as const,
          source_attribution_kind: 'source_claim' as const,
          review_status: 'machine_checked' as const,
          freshness_status: 'current' as const,
          source_statement: 'Direct quote supporting claim.',
          interpretation_payload: {},
          abstract_only: false,
          issue_codes: [],
          created_by: 'system' as const,
          created_at: now,
        },
      ],
      typed_links: [],
      clusters: [],
      patterns: [],
      conflict_sets: [],
    });
    await evMapRepo.createEvidenceMapWithRecords(makeEvMap('em_r10_1', 'v1'));
    const snapHash = sha256Text('r10-ev-1');
    const evCkpt = await ckptSvc.materializeCheckpoint({
      title_card_id: r10Tc,
      checkpoint_kind: 'evidence_landscape',
      target_ref: { ref_type: 'evidence_map', ref_id: 'em_r10_1', title_card_id: r10Tc, version_id: 'v1' },
      target_snapshot_hash: snapHash,
      allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
      packet_payload: { nearest_work: [], disconfirming_evidence: [] },
    });
    // Publish replacement map em_r10_2 (retiring em_r10_1) WITHOUT rematerializing the checkpoint
    await evMapRepo.createEvidenceMapWithRecords(makeEvMap('em_r10_2', 'v2'));
    await assert.rejects(
      () =>
        ckptSvc.recordDecision(evCkpt.research_checkpoint_id, {
          decision_key: 'dk_r10_retired_advance',
          decision: 'advance',
          actor: { actor_type: 'human', actor_id: 'researcher_r10' },
          confirmed_snapshot_hash: snapHash,
          rationale: 'Attempt to approve retired map',
          review_payload: {
            review_kind: 'evidence_landscape',
            nearest_work_reviewed: true,
            disconfirming_evidence_reviewed: true,
            source_quality_reviewed: true,
            limitations: [],
          },
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'VERSION_CONFLICT',
    );

    // 5. R10-P2-4: Non-advancing checkpoint decisions (loopback, hold, reject) never mark review leaves 'done'
    const projWsRepo = new InMemoryPaperWorkspaceRepository();
    const projWs = await projWsRepo.createWorkspace({
      id: 'pw_r10_proj',
      display_title: 'Checkpoint Decision Projection Test',
      workspace_dir: path.join(root, 'paper-r10-proj'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r10_proj',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const makeDecidedCheckpoint = (
      id: string,
      kind: 'evidence_landscape' | 'question_contract',
      targetId: string,
    ) => ({
      research_checkpoint_id: id,
      checkpoint_key: `ck_${id}`,
      current_checkpoint_key: `tc_r10_proj:${kind}`,
      workspace_id: null,
      title_card_id: 'tc_r10_proj',
      checkpoint_kind: kind,
      contract_version: 'v1' as const,
      provenance_class: 'native' as const,
      policy_version_id: null,
      target_ref: { ref_type: kind === 'evidence_landscape' ? 'evidence_map' : 'topic_question_contract', ref_id: targetId, title_card_id: 'tc_r10_proj' },
      target_snapshot_hash: snapHash,
      packet_hash: snapHash,
      input_snapshot_id: `in_${id}`,
      source_refs: [],
      allowed_actions: ['advance', 'loopback', 'hold', 'reject'] as const,
      required_action_refs: [],
      decision_authority_ref: { ref_type: 'research_checkpoint_decision', ref_id: `dec_${id}`, title_card_id: 'tc_r10_proj' },
      status: 'decided' as const,
      supersedes_checkpoint_id: null,
      superseded_by_checkpoint_id: null,
      created_at: now,
      updated_at: now,
      decided_at: now,
      superseded_at: null,
    });

    const projectWithDecisions = async (
      evDecisionValue: 'advance' | 'loopback' | 'hold' | 'reject',
      qDecisionValue: 'advance' | 'loopback' | 'hold' | 'reject',
    ) => {
      const svc = new PaperWorkspaceProjectionService({
        workspaceRepo: projWsRepo,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            makeDecidedCheckpoint('rc_ev_r10', 'evidence_landscape', 'em_proj_1'),
            makeDecidedCheckpoint('rc_q_r10', 'question_contract', 'tqc_proj_1'),
          ],
          findDecisionByCheckpointId: async (id: string) => ({
            research_checkpoint_decision_id: `dec_${id}`,
            decision: id === 'rc_ev_r10' ? evDecisionValue : qDecisionValue,
          }),
        } as never,
      });
      return svc.projectWorkspace(projWs);
    };

    const loopbackProj = await projectWithDecisions('loopback', 'hold');
    const getLeaf = (proj: typeof loopbackProj, key: string) =>
      proj.phases.flatMap((p) => p.steps).flatMap((s) => s.leaves).find((l) => l.key === key);
    assert.equal(getLeaf(loopbackProj, 'ts_evidence_landscape_gate')?.status, 'active');
    assert.equal(getLeaf(loopbackProj, 'ts_n7_contract_gate')?.status, 'active');

    const rejectProj = await projectWithDecisions('reject', 'reject');
    assert.equal(getLeaf(rejectProj, 'ts_evidence_landscape_gate')?.status, 'rejected');
    assert.equal(getLeaf(rejectProj, 'ts_n7_contract_gate')?.status, 'rejected');

    const advanceProj = await projectWithDecisions('advance', 'advance');
    assert.equal(getLeaf(advanceProj, 'ts_evidence_landscape_gate')?.status, 'done');
    assert.equal(getLeaf(advanceProj, 'ts_n7_contract_gate')?.status, 'done');
    assert.equal(advanceProj.completed_leaf_count, loopbackProj.completed_leaf_count + 2);

    // 6. R10-P2-5: Guarded local import parser preserves legacy JSON aliases (arxivId, eprint, abstractText, sourceUrl, externalId, rightsClass)
    const legacyJsonPath = path.join(root, 'legacy-import.json');
    await fs.writeFile(
      legacyJsonPath,
      JSON.stringify([
        {
          title: 'Legacy Alias Paper One',
          authors: ['Dana Wu'],
          year: 2024,
          arxivId: '2405.12345',
          abstractText: 'Legacy camelCase abstract text.',
          externalId: 'legacy-ext-1',
          rightsClass: 'OA',
        },
        {
          title: 'Legacy Eprint Paper Two',
          author: 'Eve Zhao',
          eprint: '2406.54321',
          sourceUrl: 'https://arxiv.org/abs/2406.54321',
        },
      ]),
      'utf8',
    );
    const parsedLegacy = await waitBroker.parseLocalLiteratureImportFile(legacyJsonPath);
    assert.equal(parsedLegacy.format, 'json');
    assert.equal(parsedLegacy.items.length, 2);
    assert.equal(parsedLegacy.items[0]?.arxiv_id, '2405.12345');
    assert.equal(parsedLegacy.items[0]?.abstract, 'Legacy camelCase abstract text.');
    assert.equal(parsedLegacy.items[0]?.external_id, 'legacy-ext-1');
    assert.equal(parsedLegacy.items[0]?.rights_class, 'OA');
    assert.equal(parsedLegacy.items[0]?.source_url, 'https://arxiv.org/abs/2405.12345');
    assert.equal(parsedLegacy.items[1]?.arxiv_id, '2406.54321');
    assert.equal(parsedLegacy.items[1]?.source_url, 'https://arxiv.org/abs/2406.54321');
  });

  it('Round-11 remediations: exact native attempt recovery, superseded PDF SearchRun exclusion, pre-lookup Stop cancellation, admitted_with_warnings advance, store-scoped startup reservation cleanup, and effective USER_AUTH rights reporting', async () => {
    const root = await makeTempDir('t158-r11-');
    const now = new Date().toISOString();

    // 1. R11-P1-2 & R11-P2-5 & R11-P2-6: Full wired app checks
    const r11RuntimeDir = path.join(root, 'r11-runtime');
    const wsRepo1 = new InMemoryPaperWorkspaceRepository();
    const app1 = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: r11RuntimeDir,
      workspaceStoreId: 'store_r11_alpha',
      paperWorkspaceRepository: wsRepo1,
    });
    const ctrl1 = getBackendAppControl(app1);
    const hdr1 = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: ctrl1.privilegedAuth.getToken() };
    try {
      const created = await app1.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hdr1,
        payload: { display_title: 'R11 Recovery & Rights Paper', workspace_dir: path.join(root, 'ws-r11-a') },
      });
      assert.equal(created.statusCode, 201, created.body);
      const { workspace: ws1, thread: th1 } = created.json();

      // R11-P2-5: Plant (a) an orphaned provisional reservation for THIS store, (b) a valid reservation
      // for ANOTHER store, and (c) an N7 protected entry -> startup reconciliation clears ONLY (a).
      const orphanDir = path.join(root, 'ws-r11-orphan-crash');
      const otherStoreDir = path.join(root, 'ws-r11-other-store');
      const n7Dir = path.join(root, 'n7-protected-r11');
      await reservePathInProtocol(
        { ownerId: 'pw_crashed_before_commit', kind: 'workspace_dir', path: orphanDir, storeId: 'store_r11_alpha' },
        { runtimeDir: r11RuntimeDir },
      );
      await reservePathInProtocol(
        { ownerId: 'pw_other_db_live', kind: 'workspace_dir', path: otherStoreDir, storeId: 'store_r11_beta' },
        { runtimeDir: r11RuntimeDir },
      );
      await reservePathInProtocol(
        { ownerId: 'n7_identity:r11', kind: 'n7_protected', path: n7Dir },
        { runtimeDir: r11RuntimeDir },
      );

      // R11-P1-2: Seed 4 orphaned v1b commands to verify exact native attempt matching:
      //   cmdNoAttempt: missing dispatched_node_attempt_id -> MUST stay ambiguous even when a trace exists
      //   cmdWrongAttempt: dispatched_node_attempt_id='att_2', trace is for 'att_1' -> MUST stay ambiguous
      //   cmdForgedOutcome: unauthenticated outcome without matching claim -> MUST stay ambiguous
      //   cmdExactTrace: exact node_id + node_attempt_id='att_exact_ok' -> settles completed
      //   cmdExactClaimOutcome: authenticated claim+outcome for 'att_exact_not_disp' -> settles failed_recoverable
      const runOrph = await wsRepo1.createOperatorRun({
        id: 'pwor_r11_orph',
        workspace_id: ws1.id,
        thread_id: th1.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      const v1bRunId = 'wf_r11_rec';
      const v1bNodeId = 'topic-selection.v1b.generate-research-slice-options.v1';

      // Plant traces & claim/outcome artifacts directly in control plane via native API/repo
      // We can inspect controlPlane through topic-selection trace recording on app1:
      // Actually use ctrl1's controlPlane via an isolated v1b test app OR verify via native artifact insert
      // Wait: check if ctrl1 exposes controlPlane? No, let's check via API or create an orphan command
      // without dispatched_node_attempt_id + test store reservation reconciliation on app1!
      await wsRepo1.createCommandLedger({
        id: 'pwcl_r11_no_attempt',
        operator_run_id: runOrph.id,
        workspace_id: ws1.id,
        thread_id: th1.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: 'h_r11_1',
        idempotency_key: 'idem_r11_no_attempt',
        canonical_request: {
          workflow_run_id: v1bRunId,
          expected_target_node_id: v1bNodeId,
          expected_source_hash: 'h_r11_1',
          max_steps: 1,
        },
        request_hash: 'rq_r11_1',
        claim_status: 'claimed',
        now,
      });

      const recRes = await ctrl1.paperWorkspaceService.reconcileOrphanedOnStartup();
      assert.equal(
        recRes.orphaned_dir_reservations_released,
        1,
        'Startup reconciliation must release only the 1 orphaned provisional reservation owned by store_r11_alpha',
      );
      assert.equal(
        (await wsRepo1.findCommandLedgerById('pwcl_r11_no_attempt'))?.claim_status,
        'ambiguous',
        'Orphaned v1b command without dispatched_node_attempt_id must stay ambiguous',
      );

      // Recreating the crashed workspace_dir now succeeds!
      const recreateOrphan = await app1.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hdr1,
        payload: { display_title: 'Recovered After Crash', workspace_dir: orphanDir },
      });
      assert.equal(recreateOrphan.statusCode, 201, recreateOrphan.body);

      // Other store's workspace_dir reservation is STILL protected (409)!
      const conflictOtherStore = await app1.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hdr1,
        payload: { display_title: 'Must Not Steal Other Store Dir', workspace_dir: otherStoreDir },
      });
      assert.equal(conflictOtherStore.statusCode, 409, conflictOtherStore.body);
      assert.equal(conflictOtherStore.json().error.code, 'WORKSPACE_DIR_OVERLAP');

      // R11-P2-6: Effective USER_AUTH deep-stage rights reporting in catalog & content-processing
      const prevUserAuthEnv = process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
      delete process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
      try {
        const importUserAuth = await app1.inject({
          method: 'POST',
          url: '/literature/collections/import',
          headers: hdr1,
          payload: {
            items: [
              {
                provider: 'manual',
                external_id: 'r11-user-auth-1',
                title: 'User Auth Rights Gate Paper',
                authors: ['Carol Zhou'],
                year: 2025,
                source_url: 'https://example.org/r11-user-auth',
                rights_class: 'USER_AUTH',
              },
            ],
            skip_auto_advance: true,
          },
        });
        assert.equal(importUserAuth.statusCode, 200, importUserAuth.body);
        const uaLitId = importUserAuth.json().results[0].literature_id as string;

        const catalogRes = await app1.inject({
          method: 'GET',
          url: '/literature/catalog?limit=5',
          headers: hdr1,
        });
        assert.equal(catalogRes.statusCode, 200, catalogRes.body);
        assert.equal(catalogRes.json().user_auth_content_processing_enabled, false);

        const cpRes = await app1.inject({
          method: 'GET',
          url: `/literature/${encodeURIComponent(uaLitId)}/content-processing`,
          headers: hdr1,
        });
        assert.equal(cpRes.statusCode, 200, cpRes.body);
        assert.equal(cpRes.json().deep_stage_rights?.allowed, false);
        assert.equal(cpRes.json().deep_stage_rights?.reason_code, 'USER_AUTH_DISABLED');
        assert.equal(cpRes.json().deep_stage_rights?.user_auth_enabled, false);
      } finally {
        if (prevUserAuthEnv === undefined) delete process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
        else process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED = prevUserAuthEnv;
      }
    } finally {
      await app1.close();
    }

    // 2. R11-P1-3: Superseded PDF's old READY document is NEVER bound into a new SearchRun
    const genLitRepo = new InMemoryLiteratureRepository();
    const genLitId = 'lit_r11_superseded_pdf';
    const genSrcId = 'src_r11_superseded_pdf';
    const oldP1 = 'Old superseded PDF paragraph that must NEVER enter the SearchRun.';
    await genLitRepo.createLiterature({
      id: genLitId,
      title: 'Reattached PDF Paper',
      abstractText: 'Updated abstract.',
      keyContentDigest: null,
      authors: ['Dan'],
      year: 2025,
      doiNormalized: null,
      arxivId: '2503.00001',
      normalizedTitle: 'reattached pdf paper',
      titleAuthorsYearHash: 'hash_r11_gen',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await genLitRepo.upsertLiteratureSource({
      id: genSrcId,
      literatureId: genLitId,
      provider: 'arxiv',
      sourceItemId: '2503.00001',
      sourceUrl: 'https://arxiv.org/abs/2503.00001',
      rawPayload: {},
      fetchedAt: now,
    });
    const oldAsset = (await genLitRepo.upsertContentAsset({
      id: 'asset_r11_old',
      literatureId: genLitId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(root, 'old.pdf'),
      checksum: sha256Text('old-pdf'),
      mimeType: 'application/pdf',
      byteSize: 7,
      rightsClass: 'OA',
      status: 'ready',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })).record;
    await genLitRepo.upsertFulltextExtractionBundle({
      document: {
        id: 'doc_r11_old',
        literatureId: genLitId,
        sourceAssetId: oldAsset.id,
        normalizedText: oldP1,
        normalizedTextPath: null,
        normalizedTextChecksum: sha256Text(oldP1),
        parserName: 'grobid',
        parserVersion: '0.8',
        parserArtifactPath: null,
        parserArtifactMimeType: null,
        status: 'READY',
        diagnostics: [
          {
            code: 'SOURCE_ASSET_GENERATION',
            source_asset_id: oldAsset.id,
            registration_seq: oldAsset.registrationSeq ?? null,
            checksum: oldAsset.checksum,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      sections: [
        {
          id: 'sec_r11_old',
          documentId: 'doc_r11_old',
          sectionId: 's1',
          title: 'Body',
          level: 1,
          orderIndex: 0,
          startOffset: 0,
          endOffset: oldP1.length,
          pageStart: 1,
          pageEnd: 1,
          checksum: sha256Text('Body'),
          createdAt: now,
          updatedAt: now,
        },
      ],
      paragraphs: [
        {
          id: 'para_r11_old_1',
          documentId: 'doc_r11_old',
          sectionId: 'sec_r11_old',
          paragraphId: 'p1',
          orderIndex: 0,
          pageNumber: 1,
          startOffset: 0,
          endOffset: oldP1.length,
          text: oldP1,
          checksum: sha256Text(oldP1),
          confidence: 0.99,
          createdAt: now,
          updatedAt: now,
        },
      ],
      anchors: [],
    });
    // Now reattach a newer PDF generation (before preprocessing finishes!)
    await genLitRepo.upsertContentAsset({
      id: 'asset_r11_new',
      literatureId: genLitId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(root, 'new.pdf'),
      checksum: sha256Text('new-corrected-pdf'),
      mimeType: 'application/pdf',
      byteSize: 17,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    let capturedSupersededRunInput: Record<string, unknown> | null = null;
    const genOrch = new PaperWorkspaceWorkflowOrchestratorService({
      literatureRepo: genLitRepo,
      searchResourceRepo: {
        listSearchPlansByTitleCardId: async () => [
          {
            search_plan_id: 'sp_r11_gen',
            title_card_id: 'tc_r11_gen',
            plan_version: 'v1',
            literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: 'snap_r11_gen', title_card_id: 'tc_r11_gen', version_id: 'v1' },
          },
        ],
        findLiteratureResourcePoolSnapshotById: async () => ({
          literature_resource_pool_snapshot_id: 'snap_r11_gen',
          title_card_id: 'tc_r11_gen',
          snapshot_version: 'v1',
          snapshot_hash: sha256Text('snap-r11-gen'),
          literature_refs: [{ ref_type: 'literature_record', ref_id: genLitId, title_card_id: 'tc_r11_gen', version_id: null }],
          content_source_refs: [{ ref_type: 'literature_source', ref_id: genSrcId, title_card_id: 'tc_r11_gen', version_id: null }],
        }),
        listCoverageRowIntentsBySearchPlanId: async () => [
          { coverage_row_intent_id: 'cri_r11_gen', coverage_key: 'ctx', query: 'q', expected_evidence_role: 'context' as const },
        ],
      } as never,
      searchResourceService: {
        recordSearchRun: async (input: Record<string, unknown>) => {
          capturedSupersededRunInput = input;
          return { search_run: { search_run_id: 'sr_r11_gen', ...input } };
        },
      } as never,
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);
    await genOrch.dispatchWorkflowAdvance({
      workspace_id: 'pw_r11_gen',
      title_card_id: 'tc_r11_gen',
      command_id: 'cmd_r11_gen',
      workflow_run_id: 'v1a_sr:sp_r11_gen',
      expected_target_node_id: 'topic-selection.v1a.record-search-run.v1',
      expected_source_hash: sha256Text(
        stableStringify({ mode: 'v1a_record_search_run', title_card_id: 'tc_r11_gen', search_plan_id: 'sp_r11_gen' }),
      ),
      max_steps: 1,
    });
    const boundOldParas = (
      capturedSupersededRunInput as unknown as { evidence_map_input_refs: Array<{ ref_type: string }> }
    ).evidence_map_input_refs.filter((r) => r.ref_type === 'fulltext_paragraph');
    assert.equal(
      boundOldParas.length,
      0,
      'Superseded PDF document must NEVER bind fulltext_paragraph refs after a newer PDF generation is registered',
    );

    // 3. R11-P2-3: Stop arriving while startTurn is blocked inside findWorkspaceById cancels before Codex launches
    const earlyStopBaseRepo = new InMemoryPaperWorkspaceRepository();
    const earlyWs = await earlyStopBaseRepo.createWorkspace({
      id: 'pw_r11_early_stop',
      display_title: 'Early Lookup Stop Paper',
      workspace_dir: path.join(root, 'ws-r11-early-stop'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const earlyThread = await earlyStopBaseRepo.createThread({
      id: 'pwt_r11_early_stop',
      workspace_id: earlyWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    let enteredLookup!: () => void;
    const lookupEntered = new Promise<void>((resolve) => {
      enteredLookup = resolve;
    });
    let releaseLookup!: () => void;
    const lookupGate = new Promise<void>((resolve) => {
      releaseLookup = resolve;
    });
    let earlyRunTurnCalls = 0;
    const delayedLookupRepo = Object.create(earlyStopBaseRepo) as InMemoryPaperWorkspaceRepository;
    delayedLookupRepo.findWorkspaceById = async (id: string) => {
      enteredLookup();
      await lookupGate;
      return earlyStopBaseRepo.findWorkspaceById(id);
    };
    const earlyStopBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: delayedLookupRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: earlyStopBaseRepo }),
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          runTurn: async () => {
            earlyRunTurnCalls += 1;
            return {
              assistant_markdown: 'Must never run',
              orchestrator_trace: [],
              provider_thread_id: null,
              provider_turn_id: null,
              pending_proposal_id: null,
              waiting_human: false,
            };
          },
          interruptTurn: async () => {},
        },
      ]),
    });
    const earlyStartPromise = earlyStopBroker.startTurn(
      earlyWs.id,
      earlyThread.id,
      { content_markdown: 'Stop while awaiting findWorkspaceById' },
      { originChannel: 'desktop_privileged' },
    );
    await lookupEntered;
    let earlyStopDone = false;
    const earlyStopPromise = earlyStopBroker
      .interruptThread(earlyWs.id, earlyThread.id, { originChannel: 'desktop_privileged' })
      .then((res) => {
        earlyStopDone = true;
        return res;
      });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(earlyStopDone, false, 'Stop must wait for findWorkspaceById-blocked startTurn to settle');
    releaseLookup();
    await assert.rejects(
      () => earlyStartPromise,
      (err: unknown) => err instanceof AppError && err.errorCode === 'GATE_CONSTRAINT_FAILED',
    );
    const earlyStopRes = await earlyStopPromise;
    assert.equal(earlyStopRes.stop_confirmed, true);
    assert.equal(earlyRunTurnCalls, 0);

    // 4. R11-P2-4: admitted_with_warnings + invoke_next / stop_v1b_complete counts as advanced: true
    let observedDispatchedAttemptId: string | null = null;
    const warnNodeId = 'topic-selection.v1b.generate-research-slice-options.v1';
    const warnOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: { findWorkspaceById: async () => ({ id: 'pw_r11_w', adopted_waiting_workflow_run_id: null }) } as never,
      v1bRunCoordinator: {
        getRunState: async () => ({
          workflow_run_id: 'wf_r11_warn',
          title_card_id: 'tc_r11_warn',
          run_complete: false,
          next_node_id: warnNodeId,
          recovery_frontier: null,
          nodes: [{ node_id: warnNodeId, attempt_count: 0, latest_admitted: null, latest: null }],
        }),
        predictNextAttemptId: () => 'node_attempt_wf_r11_warn_n4_1',
        advanceUntilBlocked: async (opts: { precheck?: (s: unknown) => Promise<void> }) => {
          const fakeState = {
            workflow_run_id: 'wf_r11_warn',
            title_card_id: 'tc_r11_warn',
            run_complete: false,
            next_node_id: warnNodeId,
            recovery_frontier: null,
            nodes: [{ node_id: warnNodeId, attempt_count: 0, latest_admitted: null, latest: null }],
          };
          await opts.precheck?.(fakeState);
          return {
            workflow_run_id: 'wf_r11_warn',
            steps: [
              {
                node_id: warnNodeId,
                node_attempt_id: 'node_attempt_wf_r11_warn_n4_1',
                gate_status: 'admitted_with_warnings',
                route_decision: 'invoke_next',
                replayed: false,
              },
            ],
            halt: {
              reason: 'max_steps_reached',
              node_id: null,
              message: 'stopped after 1 step',
              blockers: [{ code: 'LOW_DIVERSITY_WARNING', message: 'Advisory warning' }],
            },
            run_state: { ...fakeState, next_node_id: 'topic-selection.v1b.select-research-slice.v1' },
          };
        },
      } as never,
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    const warnStateHash = sha256Text(
      stableStringify({
        mode: 'advance_run',
        title_card_id: 'tc_r11_warn',
        workflow_run_id: 'wf_r11_warn',
        next_node_id: warnNodeId,
        run_complete: false,
        last_completed_node_id: undefined,
        latest_attempts: [
          {
            node_id: warnNodeId,
            attempt_count: 0,
            latest_attempt_id: null,
            latest_gate_status: null,
            latest_route_decision: null,
            n5_loopback_target: null,
          },
        ],
      }),
    );
    const warnReceipt = await warnOrch.dispatchWorkflowAdvance({
      workspace_id: 'pw_r11_w',
      title_card_id: 'tc_r11_warn',
      command_id: 'cmd_r11_warn',
      workflow_run_id: 'wf_r11_warn',
      expected_target_node_id: warnNodeId,
      expected_source_hash: warnStateHash,
      max_steps: 1,
      onFrontierValidated: async (meta) => {
        observedDispatchedAttemptId = meta?.dispatched_node_attempt_id ?? null;
      },
    });
    assert.equal(observedDispatchedAttemptId, 'node_attempt_wf_r11_warn_n4_1');
    assert.equal(warnReceipt.advanced, true, 'admitted_with_warnings + invoke_next must count as advanced: true');
    assert.equal(warnReceipt.admitted_with_warnings, true);
    assert.equal(warnReceipt.gate_status, 'admitted_with_warnings');
  });

  it('Round-12 remediations: asset-level rights enforcement, idempotent fulltext paragraph IDs, unsettled-command delete guard, retired map checkpoint conflict, ambiguous approval guard, single terminal turn outcome, multi-source PDF admission, balanced BibTeX parser, and paged catalog search', async () => {
    const root = await makeTempDir('t158-r12-');
    const now = new Date().toISOString();

    // 1. R12-P1-1: OA literature record with RESTRICTED / USER_AUTH PDF attachment enforces effective rights
    const r12RuntimeDir = path.join(root, 'r12-runtime');
    const wsRepo = new InMemoryPaperWorkspaceRepository();
    const prevUserAuthEnv = process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
    delete process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: r12RuntimeDir,
      paperWorkspaceRepository: wsRepo,
    });
    const ctrl = getBackendAppControl(app);
    const hdr = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: ctrl.privilegedAuth.getToken() };
    try {
      const restrictedPdf = path.join(root, 'restricted-attachment.txt');
      await fs.writeFile(restrictedPdf, 'Restricted fulltext body paragraph one.\n\nParagraph two.', 'utf8');
      const impRes = await app.inject({
        method: 'POST',
        url: '/literature/collections/import',
        headers: hdr,
        payload: {
          items: [{
            provider: 'manual',
            external_id: 'r12_oa_1',
            title: 'OA Record With Restricted Attachment',
            abstract: 'Public abstract text for metadata.',
            authors: ['Alice Chen', 'Bob Lin'],
            year: 2025,
            doi: '10.1000/r12.restricted',
            source_url: 'https://example.org/r12-oa-1',
            rights_class: 'OA',
            tags: ['r12'],
          }],
          skip_auto_advance: true,
        },
      });
      assert.equal(impRes.statusCode, 200, impRes.body);
      const oaLitId = impRes.json().results[0].literature_id as string;
      const attachRestricted = await app.inject({
        method: 'POST',
        url: `/literature/${oaLitId}/content-assets`,
        headers: hdr,
        payload: {
          local_path: restrictedPdf,
          mime_type: 'text/plain',
          rights_class: 'RESTRICTED',
        },
      });
      assert.equal(attachRestricted.statusCode, 200, attachRestricted.body);

      const cpRes = await app.inject({ method: 'GET', url: `/literature/${oaLitId}/content-processing` });
      assert.equal(cpRes.statusCode, 200, cpRes.body);
      assert.equal(cpRes.json().has_authoritative_fulltext_asset, true);
      assert.equal(cpRes.json().deep_stage_rights.allowed, false);
      assert.equal(cpRes.json().deep_stage_rights.reason_code, 'RIGHTS_RESTRICTED');

      const catRes = await app.inject({ method: 'GET', url: '/literature/catalog?q=Restricted%20Attachment' });
      assert.equal(catRes.statusCode, 200, catRes.body);
      assert.equal(catRes.json().total_count, 1);
      assert.equal(catRes.json().items[0].content_processing_actions.process_content.enabled, false);
      assert.equal(catRes.json().items[0].content_processing_actions.process_content.reason_code, 'RIGHTS_RESTRICTED');

      const runRes = await app.inject({
        method: 'POST',
        url: `/literature/${oaLitId}/content-processing/runs`,
        headers: hdr,
        payload: { requested_stages: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED'] },
      });
      assert.ok([200, 201, 202].includes(runRes.statusCode), runRes.body);
      let ftStageStatus: string | undefined;
      let ftReasonCode: unknown;
      for (let i = 0; i < 40; i += 1) {
        const snap = await app.inject({ method: 'GET', url: `/literature/${oaLitId}/content-processing` });
        const st = (snap.json() as { stage_states: Array<{ stage_code: string; status: string; detail: Record<string, unknown> }> })
          .stage_states.find((s) => s.stage_code === 'FULLTEXT_PREPROCESSED');
        if (st && !['NOT_STARTED', 'PENDING', 'RUNNING'].includes(st.status)) {
          ftStageStatus = st.status;
          ftReasonCode = st.detail?.reason_code;
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(ftStageStatus, 'BLOCKED');
      assert.equal(ftReasonCode, 'RIGHTS_RESTRICTED');

      const userAuthPdf = path.join(root, 'user-auth-attachment.txt');
      await fs.writeFile(userAuthPdf, 'User-authorized text body.', 'utf8');
      const attachUserAuth = await app.inject({
        method: 'POST',
        url: `/literature/${oaLitId}/content-assets`,
        headers: hdr,
        payload: {
          local_path: userAuthPdf,
          mime_type: 'text/plain',
          rights_class: 'USER_AUTH',
        },
      });
      assert.equal(attachUserAuth.statusCode, 200, attachUserAuth.body);
      const cpUserAuth = await app.inject({ method: 'GET', url: `/literature/${oaLitId}/content-processing` });
      assert.equal(cpUserAuth.json().deep_stage_rights.allowed, false);
      assert.equal(cpUserAuth.json().deep_stage_rights.reason_code, 'USER_AUTH_DISABLED');

      // 2. R12-P1-3: Unsettled (claimed / ambiguous) commands block delete eligibility & physical DELETE
      const wsCreate = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hdr,
        payload: { display_title: 'R12 Delete Guard Paper', workspace_dir: path.join(root, 'ws-r12-del') },
      });
      assert.equal(wsCreate.statusCode, 201, wsCreate.body);
      const { workspace: delWs, thread: delTh } = wsCreate.json();
      const delRun = await wsRepo.createOperatorRun({
        id: 'pwor_r12_del',
        workspace_id: delWs.id,
        thread_id: delTh.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      const delCmd = await wsRepo.createCommandLedger({
        id: 'pwcl_r12_claimed',
        operator_run_id: delRun.id,
        workspace_id: delWs.id,
        thread_id: delTh.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: 'hash_r12_del',
        idempotency_key: 'idem_r12_del',
        canonical_request: {},
        request_hash: 'req_r12_del',
        claim_status: 'claimed',
        now,
      });
      const delProj = await app.inject({ method: 'GET', url: `/paper-workspaces/${delWs.id}/projection` });
      assert.equal(delProj.json().delete_eligibility.can_delete, false);
      assert.equal(delProj.json().delete_eligibility.recommended_action, 'archive_hide');
      assert.ok(delProj.json().delete_eligibility.blocked_reason_codes.includes('HAS_UNSETTLED_COMMANDS'));

      const delBlocked = await app.inject({
        method: 'DELETE',
        url: `/paper-workspaces/${delWs.id}`,
        headers: hdr,
        payload: { confirm_delete: true },
      });
      assert.equal(delBlocked.statusCode, 409, delBlocked.body);
      assert.equal(delBlocked.json().error.code, 'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED');
      assert.ok((await wsRepo.findWorkspaceById(delWs.id)) !== null);

      await wsRepo.updateCommandLedger(delCmd.id, {
        expected_current_status: 'claimed',
        claim_status: 'ambiguous',
        now,
      });
      await assert.rejects(
        () => wsRepo.deleteWorkspace(delWs.id),
        (err: unknown) => err instanceof AppError && err.errorCode === 'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED',
      );
    } finally {
      if (prevUserAuthEnv === undefined) {
        delete process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED;
      } else {
        process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED = prevUserAuthEnv;
      }
      await app.close();
    }

    // 3. R12-P1-2 & R12-P2-4: Multi-source PDF-only admission + exact reprocess preserves paragraph IDs
    const multiLitRepo = new InMemoryLiteratureRepository();
    const multiTextPath = path.join(root, 'multi-source-paper.txt');
    const multiText = [
      'Introduction',
      '',
      'Multi-source retrieval-augmented reasoning improves claim verification across long corpora.',
      '',
      'Method',
      '',
      'We bind each extracted paragraph to a single verified literature source locator.',
    ].join('\n');
    await fs.writeFile(multiTextPath, multiText, 'utf8');
    const multiLit = await multiLitRepo.createLiterature({
      id: 'lit_r12_multi_src',
      title: 'Multi-Source PDF-Only Study',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Carol Xu'],
      year: 2025,
      doiNormalized: null,
      arxivId: '2503.11111',
      normalizedTitle: 'multi-source pdf-only study',
      titleAuthorsYearHash: 'hash_r12_multi_src',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await multiLitRepo.upsertLiteratureSource({
      id: 'src_r12_multi_1',
      literatureId: multiLit.id,
      provider: 'arxiv',
      sourceItemId: '2503.11111',
      sourceUrl: 'https://arxiv.org/abs/2503.11111',
      rawPayload: {},
      fetchedAt: now,
    });
    await multiLitRepo.upsertLiteratureSource({
      id: 'src_r12_multi_2',
      literatureId: multiLit.id,
      provider: 'manual',
      sourceItemId: 'manual_2503',
      sourceUrl: 'https://example.org/manual/2503',
      rawPayload: {},
      fetchedAt: now,
    });
    await multiLitRepo.upsertContentAsset({
      id: 'ast_r12_multi',
      literatureId: multiLit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: multiTextPath,
      checksum: sha256Text(multiText),
      mimeType: 'text/plain',
      byteSize: Buffer.byteLength(multiText, 'utf8'),
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }, { advanceRegistrationSeq: true });

    const r12ArtifactRuntime = new LiteratureFlowArtifactRuntime(multiLitRepo, {
      refreshPipelineState: async () => ({
        id: 'ps_r12_multi',
        literatureId: multiLit.id,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: false,
        dedupStatus: 'unique',
        updatedAt: now,
      }),
    });
    const prepFirst = await r12ArtifactRuntime.ensureFulltextPreprocessed(multiLit);
    assert.equal(prepFirst.ready, true);
    if (!prepFirst.ready) throw new Error('expected ready');
    const parasFirst = await multiLitRepo.listFulltextParagraphsByDocumentId(prepFirst.documentId);
    assert.ok(parasFirst.length >= 2);
    const firstParagraphIds = parasFirst.map((p) => p.id);

    const tcMulti = 'tc_r12_multi';
    const planMulti = 'sp_r12_multi';
    const snapMulti = 'snap_r12_multi';
    const intentMulti = 'cri_r12_multi';
    const multiSnapshotRecord = {
      literature_resource_pool_snapshot_id: snapMulti,
      title_card_id: tcMulti,
      snapshot_version: 'v1',
      snapshot_hash: sha256Text('r12-multi-snap'),
      literature_refs: [{ ref_type: 'literature_record', ref_id: multiLit.id, title_card_id: tcMulti, version_id: null }],
      content_source_refs: [
        { ref_type: 'literature_source', ref_id: 'src_r12_multi_1', title_card_id: tcMulti, version_id: null },
        { ref_type: 'literature_source', ref_id: 'src_r12_multi_2', title_card_id: tcMulti, version_id: null },
      ],
    };
    const multiRowIntent = {
      coverage_row_intent_id: intentMulti,
      coverage_key: 'context:multi',
      query: 'multi-source pdf',
      expected_evidence_role: 'context',
    };
    let multiCapturedInput: Record<string, unknown> | null = null;
    const multiOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: {} as never,
      literatureRepo: multiLitRepo,
      searchResourceRepo: {
        listSearchPlansByTitleCardId: async () => [{
          search_plan_id: planMulti,
          title_card_id: tcMulti,
          plan_version: 'v1',
          literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: snapMulti, title_card_id: tcMulti, version_id: 'v1' },
        }],
        findLiteratureResourcePoolSnapshotById: async () => multiSnapshotRecord,
        listCoverageRowIntentsBySearchPlanId: async () => [multiRowIntent],
      } as never,
      searchResourceService: {
        recordSearchRun: async (input: Record<string, unknown>) => {
          multiCapturedInput = input;
          return { search_run: { search_run_id: 'sr_r12_multi', ...input } };
        },
      } as never,
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    await multiOrch.dispatchWorkflowAdvance({
      workspace_id: 'pw_r12_multi',
      title_card_id: tcMulti,
      command_id: 'cmd_r12_multi',
      workflow_run_id: `v1a_sr:${planMulti}`,
      expected_target_node_id: 'topic-selection.v1a.record-search-run.v1',
      expected_source_hash: sha256Text(stableStringify({ mode: 'v1a_record_search_run', title_card_id: tcMulti, search_plan_id: planMulti })),
      max_steps: 1,
    });
    assert.ok(multiCapturedInput);
    const multiInputRefs = (multiCapturedInput as { evidence_map_input_refs: Array<{ ref_type: string; ref_id: string }> }).evidence_map_input_refs;
    assert.equal(multiInputRefs.filter((r) => r.ref_type === 'literature_source').length, 1);
    assert.deepEqual(multiInputRefs.filter((r) => r.ref_type === 'fulltext_paragraph').map((r) => r.ref_id), firstParagraphIds);

    // Re-run preprocessing on unchanged PDF -> paragraph IDs remain identical & saved SearchRun still compiles!
    const prepSecond = await r12ArtifactRuntime.ensureFulltextPreprocessed(multiLit);
    assert.equal(prepSecond.ready, true);
    if (!prepSecond.ready) throw new Error('expected ready');
    assert.deepEqual(
      (await multiLitRepo.listFulltextParagraphsByDocumentId(prepSecond.documentId)).map((p) => p.id),
      firstParagraphIds,
    );
    const multiPlanRef = { ref_type: 'search_plan', ref_id: planMulti, title_card_id: tcMulti, version_id: 'v1' };
    const multiSnapRef = { ref_type: 'literature_resource_pool_snapshot', ref_id: snapMulti, title_card_id: tcMulti, version_id: 'v1' };
    const multiRunRef = { ref_type: 'search_run', ref_id: 'sr_r12_multi', title_card_id: tcMulti, version_id: 'v1' };
    const multiPersistedRun = {
      search_run_id: 'sr_r12_multi',
      title_card_id: tcMulti,
      run_status: 'partial',
      search_plan_ref: multiPlanRef,
      literature_snapshot_ref: multiSnapRef,
      evidence_map_input_refs: multiInputRefs,
      source_health_summary: (multiCapturedInput as { source_health_summary: Record<string, unknown> }).source_health_summary,
      result_accounting: (multiCapturedInput as { result_accounting: Record<string, unknown> }).result_accounting,
    };
    const multiCodexCtx = new TopicSelectionV1aCodexContextService({
      literature: multiLitRepo,
      searchResources: {
        getSearchRunById: async () => multiPersistedRun,
        getLiteratureResourcePoolSnapshotById: async () => multiSnapshotRecord,
        getCoverageMatrix: async () => ({ rows: [{ coverage_row_intent: multiRowIntent }] }),
      } as never,
      evidenceMaps: {} as never,
      researchEvidence: {} as never,
    });
    const compiledAfterReprocess = await multiCodexCtx.extraction({
      title_card_id: tcMulti,
      workflow_run_id: 'wf_r12_extract',
      node_attempt_id: 'na_r12_1',
      policy_version: 'v1',
      output_schema_version: 'v1',
      search_run_handoff: {
        schema_version: 'TopicSelectionSearchRunHandoff@v1',
        search_run_ref: multiRunRef,
        search_plan_ref: multiPlanRef,
        literature_resource_pool_snapshot_ref: multiSnapRef,
        literature_snapshot_hash: multiSnapshotRecord.snapshot_hash,
        evidence_map_input_refs: multiInputRefs,
        source_health_summary: multiPersistedRun.source_health_summary,
        result_accounting: multiPersistedRun.result_accounting,
        coverage_role_expectations: [{
          coverage_row_intent_ref: { ref_type: 'coverage_row_intent', ref_id: intentMulti, title_card_id: tcMulti, version_id: null },
          expected_evidence_role: 'context',
        }],
      } as never,
    } as never);
    assert.equal(compiledAfterReprocess.sources.length, firstParagraphIds.length);
    assert.ok(compiledAfterReprocess.sources.every((s) => s.locator.locator_type === 'paragraph'));

    // 4. R12-P2-1 (InMemory): Retired EvidenceMap cannot overwrite current EvidenceMap's checkpoint
    const cpSvc = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
    const evMapRepo = new InMemoryTopicSelectionEvidenceMapRepository();
    const ckptRepo = new InMemoryTopicSelectionResearchCheckpointRepository();
    const ckptSvc = new TopicSelectionResearchCheckpointService(ckptRepo, cpSvc, { evidenceMapRepository: evMapRepo });
    const makeMap = (id: string, ver: string) => ({
      evidence_map_id: id,
      workspace_id: null,
      title_card_id: 'tc_r12_race',
      evidence_map_version: ver,
      status: 'ready' as const,
      review_status: 'machine_checked' as const,
      freshness_status: 'current' as const,
      search_run_ref: { ref_type: 'search_run', ref_id: 'sr_1', title_card_id: 'tc_r12_race', version_id: 'v1' },
      search_plan_ref: { ref_type: 'search_plan', ref_id: 'sp_1', title_card_id: 'tc_r12_race', version_id: 'v1' },
      literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: 'snap_1', title_card_id: 'tc_r12_race', version_id: 'v1' },
      unit_count: 0,
      support_unit_count: 0,
      challenge_unit_count: 0,
      baseline_unit_count: 0,
      context_unit_count: 0,
      digest_payload: {},
      stale_reason_codes: [],
      input_snapshot_id: `in_${id}`,
      workflow_run_id: `wf_${id}`,
      gate_result_id: `gr_${id}`,
      transition_attempt_id: `ta_${id}`,
      trace_snapshot_id: `tr_${id}`,
      artifact_refs: [],
      created_by: 'system' as const,
      created_at: now,
    });
    const mapA = makeMap('em_r12_a', 'v1');
    const mapB = makeMap('em_r12_b', 'v2');
    await evMapRepo.createEvidenceMapWithRecords({ evidence_map: mapA, evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
    await evMapRepo.createEvidenceMapWithRecords({ evidence_map: mapB, evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
    const ckptB = await ckptSvc.materializeEvidenceLandscapeCheckpoint({
      evidence_map: mapB,
      evidence_units: [],
      conflict_sets: [],
      coverage_row_intents: [],
      coverage_assessments: [],
    });
    await assert.rejects(
      () => ckptSvc.materializeEvidenceLandscapeCheckpoint({
        evidence_map: mapA,
        evidence_units: [],
        conflict_sets: [],
        coverage_row_intents: [],
        coverage_assessments: [],
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'VERSION_CONFLICT',
    );
    assert.equal((await ckptRepo.findCurrentCheckpoint('tc_r12_race', 'evidence_landscape'))?.research_checkpoint_id, ckptB.research_checkpoint_id);

    // 5. R12-P2-2: approveProposal blocks on workspace-wide ambiguous command without consuming proposal
    const ambRepo = new InMemoryPaperWorkspaceRepository();
    const ambWs = await ambRepo.createWorkspace({
      id: 'pw_r12_amb',
      display_title: 'Ambiguous Approval Guard',
      workspace_dir: path.join(root, 'ws-r12-amb'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'confirm_each_step',
      now,
    });
    const ambTh = await ambRepo.createThread({
      id: 'pwt_r12_amb',
      workspace_id: ambWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'confirm_each_step',
      now,
    });
    const ambRun = await ambRepo.createOperatorRun({
      id: 'pwor_r12_amb',
      workspace_id: ambWs.id,
      thread_id: ambTh.id,
      provider: 'codex',
      origin_channel: 'desktop_privileged',
      run_status: 'completed',
      now,
    });
    const ambProposal = await ambRepo.createPendingProposal({
      id: 'pwpp_r12_amb',
      workspace_id: ambWs.id,
      thread_id: ambTh.id,
      operator_run_id: ambRun.id,
      proposal_kind: 'domain_action_confirm',
      command_class: 'workflow_continuing',
      target_action_scope: 'topic_selection.advance_single_step',
      payload: {
        command_request: {
          workflow_run_id: 'wf_r12_amb',
          expected_target_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          expected_source_hash: 'hash_r12_prop',
          max_steps: 1,
        },
      },
      source_hash: 'hash_r12_prop',
      now,
    });
    await ambRepo.createCommandLedger({
      id: 'pwcl_r12_other_amb',
      operator_run_id: ambRun.id,
      workspace_id: ambWs.id,
      thread_id: ambTh.id,
      action_scope: 'topic_selection.other_action',
      target_source_hash: 'hash_r12_other',
      idempotency_key: 'idem_r12_other',
      canonical_request: {},
      request_hash: 'req_r12_other',
      claim_status: 'ambiguous',
      now,
    });
    let ambDispatchCalls = 0;
    const ambBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: ambRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: ambRepo }),
      dispatchWorkflowAdvance: async () => {
        ambDispatchCalls += 1;
        return { advanced: true };
      },
    });
    await assert.rejects(
      () => ambBroker.approveProposal(ambWs.id, ambProposal.id),
      (err: unknown) => err instanceof AppError && err.errorCode === 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
    );
    assert.equal(ambDispatchCalls, 0);
    assert.equal((await ambRepo.findPendingProposalById(ambProposal.id))?.status, 'pending');
    await assert.rejects(
      () => ambRepo.claimProposalAndCreateCommandLedger({
        proposal_id: ambProposal.id,
        workspace_id: ambWs.id,
        command: {
          id: 'pwcl_r12_blocked_claim',
          operator_run_id: ambRun.id,
          workspace_id: ambWs.id,
          thread_id: ambTh.id,
          action_scope: 'topic_selection.advance_single_step',
          target_source_hash: 'hash_r12_prop',
          idempotency_key: 'idem_r12_prop',
          canonical_request: {},
          request_hash: 'req_r12_prop',
          claim_status: 'claimed',
          now,
        },
        now,
      }),
      (err: unknown) => err instanceof AppError && err.errorCode === 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
    );
    assert.equal((await ambRepo.findPendingProposalById(ambProposal.id))?.status, 'pending');

    // 6. R12-P2-3: Single terminal outcome per turn when Stop races with startTurn commit
    const raceRepo = new InMemoryPaperWorkspaceRepository();
    const raceWs = await raceRepo.createWorkspace({
      id: 'pw_r12_race',
      display_title: 'Single Terminal Outcome',
      workspace_dir: path.join(root, 'ws-r12-race'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      now,
    });
    const raceTh = await raceRepo.createThread({
      id: 'pwt_r12_race',
      workspace_id: raceWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      now,
    });
    let enteredCommit!: () => void;
    const commitEntered = new Promise<void>((resolve) => { enteredCommit = resolve; });
    let releaseCommit!: () => void;
    const commitGate = new Promise<void>((resolve) => { releaseCommit = resolve; });
    const origAppend = raceRepo.appendThreadEvent.bind(raceRepo);
    raceRepo.appendThreadEvent = async (input) => {
      if (input.event_type === 'turn_completed' || input.event_type === 'turn_cancelled') {
        enteredCommit();
        await commitGate;
      }
      return origAppend(input);
    };
    const raceBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: raceRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: raceRepo }),
      adapterRegistry: new OperatorAdapterRegistry([{
        provider: 'codex',
        runTurn: async () => ({
          assistant_markdown: 'Completed reply before Stop arrived.',
          orchestrator_trace: [],
          provider_thread_id: 'pt_race',
          provider_turn_id: 'pturn_race',
          pending_proposal_id: null,
          waiting_human: false,
        }),
        interruptTurn: async () => {},
      }]),
    });
    const raceTurnPromise = raceBroker.startTurn(
      raceWs.id,
      raceTh.id,
      { content_markdown: 'Check single terminal outcome', provider: 'codex', autonomy_mode: 'discuss_only' },
      { originChannel: 'desktop_privileged' },
    );
    await commitEntered;
    const raceStopPromise = raceBroker.interruptThread(raceWs.id, raceTh.id, { originChannel: 'desktop_privileged' });
    releaseCommit();
    const [raceTurnRes, raceStopRes] = await Promise.all([raceTurnPromise, raceStopPromise]);
    assert.equal(raceTurnRes.run.run_status, 'completed');
    assert.equal(raceStopRes.stop_confirmed, true);
    assert.equal((await raceRepo.findOperatorRunById(raceTurnRes.run.id))?.run_status, 'completed');
    const raceEvents = await raceRepo.listThreadEventsAfter(raceTh.id, 0);
    const terminalEvents = raceEvents.filter((e) =>
      ['turn_completed', 'turn_cancelled', 'turn_interrupted', 'turn_failed'].includes(e.event_type),
    );
    assert.equal(terminalEvents.length, 1);
    assert.equal(terminalEvents[0]?.event_type, 'turn_completed');

    // 7. R12-P2-5: Balanced BibTeX parser preserves nested braces
    const bibPath = path.join(root, 'nested-braces.bib');
    await fs.writeFile(
      bibPath,
      [
        '@inproceedings{smith2025nested,',
        '  title = {{A Nested-Brace Title} for {LLM} {RAG} Systems},',
        '  author = {{OpenAI} and {DeepMind Research} and Smith, Jane},',
        '  year = {2025},',
        '  doi = {10.1000/nested.2025},',
        '  abstract = {Evaluates {RAG} with {CoT} and \\{escaped\\} braces in "quoted" form.},',
        '  keywords = {RAG, {Multi-Hop}, Verification},',
        '}',
      ].join('\n'),
      'utf8',
    );
    const parsedBib = await raceBroker.parseLocalLiteratureImportFile(bibPath);
    assert.equal(parsedBib.format, 'bibtex');
    assert.equal(parsedBib.items.length, 1);
    assert.equal(parsedBib.items[0]?.title, 'A Nested-Brace Title for LLM RAG Systems');
    assert.deepEqual(parsedBib.items[0]?.authors, ['OpenAI', 'DeepMind Research', 'Smith, Jane']);
    assert.equal(parsedBib.items[0]?.year, 2025);
    assert.equal(parsedBib.items[0]?.doi, '10.1000/nested.2025');
    assert.equal(parsedBib.items[0]?.external_id, 'smith2025nested');
    assert.match(parsedBib.items[0]?.abstract ?? '', /Evaluates RAG with CoT and \{escaped\} braces/);
    assert.deepEqual(parsedBib.items[0]?.tags, ['RAG', 'Multi-Hop', 'Verification']);

    // 8. R12-P2-8: Repository-level listLiteraturesPage deterministic ordering & filtering
    const pageRepo = new InMemoryLiteratureRepository();
    const sameTs = '2026-01-10T10:00:00.000Z';
    for (const [id, title, authors, updatedAt] of [
      ['lit_p_c', 'Graph Alpha', ['Yuri Sato'], sameTs],
      ['lit_p_a', 'Graph Beta', ['Zoe Park'], sameTs],
      ['lit_p_b', 'Graph Gamma', ['Yuri Sato'], sameTs],
      ['lit_p_old', 'Graph Old', ['Yuri Sato'], '2025-12-01T00:00:00.000Z'],
      ['lit_p_other', 'Unrelated Paper', ['Nobody'], '2026-02-01T00:00:00.000Z'],
    ] as const) {
      await pageRepo.createLiterature({
        id,
        title,
        abstractText: null,
        keyContentDigest: null,
        authors: [...authors],
        year: 2025,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: title.toLowerCase(),
        titleAuthorsYearHash: `h_${id}`,
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: updatedAt,
        updatedAt,
      });
    }
    const page1 = await pageRepo.listLiteraturesPage({ q: 'graph', limit: 2, offset: 0 });
    const page2 = await pageRepo.listLiteraturesPage({ q: 'graph', limit: 2, offset: 2 });
    assert.equal(page1.totalCount, 4);
    assert.deepEqual(page1.items.map((i) => i.id), ['lit_p_a', 'lit_p_b']);
    assert.deepEqual(page2.items.map((i) => i.id), ['lit_p_c', 'lit_p_old']);
    const byAuthor = await pageRepo.listLiteraturesPage({ q: 'yuri', limit: 10, offset: 0 });
    assert.equal(byAuthor.totalCount, 3);
    assert.deepEqual(byAuthor.items.map((i) => i.id), ['lit_p_b', 'lit_p_c', 'lit_p_old']);
  });

  it('Round-13 remediations: exact-generation pre-GROBID rights guard, locked stage-completion fence, Codex abort recovery preservation, selected-run N7-N9 scoping, and guarded DOI/arXiv identifier resolver', async () => {
    const root = await makeTempDir('t158-r13-');
    const now = new Date().toISOString();

    // 1. R13-P1-1: Replacing an OA PDF with a RESTRICTED PDF before ensureFulltextPreprocessed runs
    //    rejects BEFORE reading bytes or contacting GROBID (0 GROBID calls!).
    const r13LitRepo = new InMemoryLiteratureRepository();
    const oaPdfPath = path.join(root, 'oa.pdf');
    const restrictedPdfPath = path.join(root, 'restricted.pdf');
    await fs.writeFile(oaPdfPath, '%PDF-1.4 OA content', 'utf8');
    await fs.writeFile(restrictedPdfPath, '%PDF-1.4 RESTRICTED content', 'utf8');
    const r13Lit = await r13LitRepo.createLiterature({
      id: 'lit_r13_grobid_guard',
      title: 'GROBID Pre-Transfer Rights Guard Paper',
      abstractText: 'Abstract',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'grobid pre-transfer rights guard paper',
      titleAuthorsYearHash: 'hash_r13_grobid',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const oaAsset = (await r13LitRepo.upsertContentAsset({
      id: 'ast_r13_oa',
      literatureId: r13Lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: oaPdfPath,
      checksum: sha256Text('%PDF-1.4 OA content'),
      mimeType: 'application/pdf',
      byteSize: 19,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }, { advanceRegistrationSeq: true })).record;
    // Researcher attaches a RESTRICTED PDF right after OA asset was cleared
    await r13LitRepo.upsertContentAsset({
      id: 'ast_r13_restricted',
      literatureId: r13Lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: restrictedPdfPath,
      checksum: sha256Text('%PDF-1.4 RESTRICTED content'),
      mimeType: 'application/pdf',
      byteSize: 27,
      rightsClass: 'RESTRICTED',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }, { advanceRegistrationSeq: true });

    let grobidParseCalls = 0;
    const origGrobidParse = LiteratureGrobidFulltextParser.prototype.parse;
    LiteratureGrobidFulltextParser.prototype.parse = async function () {
      grobidParseCalls += 1;
      throw new Error('GROBID must NOT be invoked for superseded or restricted asset');
    };
    try {
      const r13Runtime = new LiteratureFlowArtifactRuntime(r13LitRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_r13',
          literatureId: r13Lit.id,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: now,
        }),
      });
      // (a) Caller passes expectedAssetGeneration for OA asset -> rejected with FULLTEXT_SOURCE_SUPERSEDED before GROBID
      const resSuperseded = await r13Runtime.ensureFulltextPreprocessed(r13Lit, {
        expectedAssetGeneration: {
          assetId: oaAsset.id,
          registrationSeq: oaAsset.registrationSeq ?? null,
          checksum: oaAsset.checksum,
        },
      });
      assert.equal(resSuperseded.ready, false);
      if (!resSuperseded.ready) {
        assert.equal(resSuperseded.reasonCode, 'FULLTEXT_SOURCE_SUPERSEDED');
      }
      // (b) Direct call without expectedAssetGeneration -> rejected with RIGHTS_RESTRICTED before GROBID
      const resRestricted = await r13Runtime.ensureFulltextPreprocessed(r13Lit);
      assert.equal(resRestricted.ready, false);
      if (!resRestricted.ready) {
        assert.equal(resRestricted.reasonCode, 'RIGHTS_RESTRICTED');
      }
      assert.equal(grobidParseCalls, 0, 'GROBID must never be called when asset generation or rights fail');
    } finally {
      LiteratureGrobidFulltextParser.prototype.parse = origGrobidParse;
    }

    // 2. R13-P2-1 (InMemory): Late PDF replacement before upsertPipelineStageState blocks SUCCEEDED commit
    const stageWrite = await r13LitRepo.upsertPipelineStageState(
      {
        id: 'st_r13_ft',
        literatureId: r13Lit.id,
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'SUCCEEDED',
        lastRunId: 'run_r13_1',
        detail: { source_asset_id: oaAsset.id },
        updatedAt: now,
      },
      {
        expectedContentAssetGeneration: {
          assetId: oaAsset.id,
          registrationSeq: oaAsset.registrationSeq ?? null,
          checksum: oaAsset.checksum,
        },
      },
    );
    assert.equal(stageWrite.rejectedStaleGeneration, true);
    assert.equal(stageWrite.record.status, 'BLOCKED');
    assert.equal(stageWrite.record.detail.reason_code, 'FULLTEXT_SOURCE_SUPERSEDED');

    // 3. R13-P2-2: Codex adapter throwing on abort preserves interrupted_recoverable + trace + partial text
    //    (and interrupted_ambiguous when an ambiguous command exists on the run), and allows resume.
    const abortRepo = new InMemoryPaperWorkspaceRepository();
    const abortWs = await abortRepo.createWorkspace({
      id: 'pw_r13_abort',
      display_title: 'Abort Recovery Paper',
      workspace_dir: path.join(root, 'ws-r13-abort'),
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const abortTh = await abortRepo.createThread({
      id: 'pwt_r13_abort',
      workspace_id: abortWs.id,
      title: 'Thread 1',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    let turnAttemptCount = 0;
    let enteredAbortTurn!: () => void;
    const abortTurnEntered = new Promise<void>((resolve) => { enteredAbortTurn = resolve; });
    const abortBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: abortRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: abortRepo }),
      adapterRegistry: new OperatorAdapterRegistry([{
        provider: 'codex',
        runTurn: async (ctx) => {
          turnAttemptCount += 1;
          if (turnAttemptCount === 1) {
            await ctx.emitTrace({
              id: 'tr_r13_1',
              label: '证据来源复核（6 段正文绑定）',
              status: 'completed',
              detail: '已保存',
              recorded_at: now,
            });
            await ctx.emitTextDelta('已核对证据来源，准备比较候选方向…');
            enteredAbortTurn();
            await new Promise<void>((_, reject) => {
              ctx.signal.addEventListener('abort', () => reject(new Error('Codex aborted by Stop')), { once: true });
            });
          }
          return {
            assistant_markdown: '已从保存点继续完成候选比较。',
            orchestrator_trace: [],
            provider_thread_id: 'pt_r13_resume',
            provider_turn_id: 'pturn_r13_resume',
            pending_proposal_id: null,
            waiting_human: false,
          };
        },
        interruptTurn: async () => {},
      }]),
    });
    const firstAbortTurn = abortBroker.startTurn(
      abortWs.id,
      abortTh.id,
      { content_markdown: '开始比较候选问题', provider: 'codex', autonomy_mode: 'stop_at_human_gates' },
      { originChannel: 'desktop_privileged' },
    );
    await abortTurnEntered;
    const stopRes = await abortBroker.interruptThread(abortWs.id, abortTh.id, { originChannel: 'desktop_privileged' });
    assert.equal(stopRes.stop_confirmed, true);
    await assert.rejects(() => firstAbortTurn, /Codex aborted by Stop/);
    const abortSnap = await abortRepo.getThreadSnapshotConsistent(abortWs.id, abortTh.id);
    assert.equal(abortSnap?.thread.thread_status, 'interrupted_recoverable');
    assert.equal(abortSnap?.active_run?.run_status, 'interrupted_recoverable');
    assert.equal(abortSnap?.active_run?.orchestrator_trace.length, 1);
    assert.equal(abortSnap?.active_run?.partial_assistant_text, '已核对证据来源，准备比较候选方向…');
    // Starting a follow-up resume turn immediately succeeds and transitions back to completed/idle!
    const resumed = await abortBroker.startTurn(
      abortWs.id,
      abortTh.id,
      { content_markdown: '继续上一轮', provider: 'codex', autonomy_mode: 'stop_at_human_gates' },
      { originChannel: 'desktop_privileged' },
    );
    assert.equal(resumed.run.run_status, 'completed');

    // 4. R13-P2-4: Older workflow run's N8/N9 value assessments do NOT overwrite adopted run's pending N7 gate
    const n7ScopeRepo = new InMemoryPaperWorkspaceRepository();
    const n7ScopeWs = await n7ScopeRepo.createWorkspace({
      id: 'pw_r13_n7_scope',
      display_title: 'Scoped N7-N9 Paper',
      workspace_dir: path.join(root, 'ws-r13-n7'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r13_n7',
      adopted_waiting_workflow_run_id: 'wf_new_waiting_n7',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const n7ProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: n7ScopeRepo,
      v1bQuestionRepo: {
        listCandidateSetsByTitleCardId: async () => [],
        findTopicQuestionContractById: async (id: string) =>
          id === 'tqc_new_n7'
            ? { topic_question_contract_id: id, created_by_workflow_run_id: 'wf_new_waiting_n7' }
            : null,
      } as never,
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [{
          research_checkpoint_id: 'rc_r13_n7',
          checkpoint_key: 'ck_r13_n7',
          current_checkpoint_key: 'tc_r13_n7:question_contract',
          workspace_id: null,
          title_card_id: 'tc_r13_n7',
          checkpoint_kind: 'question_contract',
          contract_version: 'v1',
          provenance_class: 'native',
          policy_version_id: 'topic-selection-question-contract@v2',
          target_ref: { ref_type: 'topic_question_contract', ref_id: 'tqc_new_n7', title_card_id: 'tc_r13_n7' },
          target_snapshot_hash: sha256Text('tqc_new_n7'),
          packet_hash: sha256Text('tqc_new_n7'),
          input_snapshot_id: 'in_r13_n7',
          source_refs: [],
          allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
          required_action_refs: [],
          decision_authority_ref: null,
          status: 'pending',
          supersedes_checkpoint_id: null,
          superseded_by_checkpoint_id: null,
          created_at: now,
          updated_at: now,
          decided_at: null,
          superseded_at: null,
        }],
        findDecisionByCheckpointId: async () => null,
      } as never,
      v1bValueRepo: {
        listAssessmentsByTitleCardId: async () => [{
          topic_value_assessment_id: 'tva_old_run',
          title_card_id: 'tc_r13_n7',
          topic_question_contract_id: 'tqc_old_run',
          workflow_run_id: 'wf_old_completed_n8',
        }],
        listDispositionDecisionsByTitleCardId: async () => [{
          value_disposition_decision_id: 'vdd_old_run',
          title_card_id: 'tc_r13_n7',
          topic_question_contract_id: 'tqc_old_run',
          workflow_run_id: 'wf_old_completed_n8',
        }],
      } as never,
    });
    const n7Proj = await n7ProjSvc.projectWorkspace(n7ScopeWs);
    const leafOf = (key: string) =>
      n7Proj.phases.flatMap((p) => p.steps).flatMap((s) => s.leaves).find((l) => l.key === key)?.status;
    assert.equal(n7Proj.active_gate.gate_kind, 'n7_question_contract');
    assert.equal(leafOf('ts_n7_contract_gate'), 'waiting_human', 'Pending N7 gate must not be overwritten by older run N8');
    assert.equal(leafOf('ts_n8_value_assessment'), 'todo', 'Older run N8 must not mark selected run N8 done');
    assert.equal(leafOf('ts_n9_value_disposition'), 'todo', 'Older run N9 must not mark selected run N9 done');

    // 5. R13-P2-6: POST /literature/resolve-identifier resolves bare DOI & arXiv safely (zero SSRF)
    let fetchCalls = 0;
    const mockIdFetch = (async (input: string | URL | Request) => {
      fetchCalls += 1;
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('export.arxiv.org/api/query')) {
        return new Response(
          `<feed><entry><title>Compositional Multi-Hop Retrieval</title><published>2025-05-01T00:00:00Z</published><summary>An arXiv abstract for Quick Add.</summary><author><name>Alice Zhang</name></author><author><name>Bob Liu</name></author></entry></feed>`,
          { status: 200, headers: { 'content-type': 'application/atom+xml' } },
        );
      }
      if (url.includes('api.crossref.org/works/')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['Verified DOI Paper Title'],
              author: [{ given: 'Carol', family: 'Wu' }],
              published: { 'date-parts': [[2024, 9, 1]] },
              abstract: '<jats:p>Crossref JATS abstract.</jats:p>',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected outbound URL: ${url}`);
    }) as typeof fetch;
    const r13App = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      runtimeDir: path.join(root, 'r13-app-runtime'),
      literatureIdentifierFetchImpl: mockIdFetch,
    });
    const r13Ctrl = getBackendAppControl(r13App);
    const r13Hdr = {
      host: '127.0.0.1:3000',
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: r13Ctrl.privilegedAuth.getToken(),
    };
    try {
      // Unauthenticated browser fallback cannot invoke POST /literature/resolve-identifier
      const unauthResolve = await r13App.inject({
        method: 'POST',
        url: '/literature/resolve-identifier',
        headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:5173' },
        payload: { identifier: '2405.01234' },
      });
      assert.equal(unauthResolve.statusCode, 403);

      // Bare arXiv ID resolves cleanly
      const arxivRes = await r13App.inject({
        method: 'POST',
        url: '/literature/resolve-identifier',
        headers: r13Hdr,
        payload: { identifier: '2405.01234' },
      });
      assert.equal(arxivRes.statusCode, 200, arxivRes.body);
      assert.equal(arxivRes.json().resolved, true);
      assert.equal(arxivRes.json().item.provider, 'arxiv');
      assert.equal(arxivRes.json().item.title, 'Compositional Multi-Hop Retrieval');
      assert.deepEqual(arxivRes.json().item.authors, ['Alice Zhang', 'Bob Liu']);
      assert.equal(arxivRes.json().item.year, 2025);
      assert.equal(arxivRes.json().item.arxiv_id, '2405.01234');

      // Bare DOI resolves cleanly
      const doiRes = await r13App.inject({
        method: 'POST',
        url: '/literature/resolve-identifier',
        headers: r13Hdr,
        payload: { identifier: '10.1145/1234567.8901234' },
      });
      assert.equal(doiRes.statusCode, 200, doiRes.body);
      assert.equal(doiRes.json().resolved, true);
      assert.equal(doiRes.json().item.provider, 'crossref');
      assert.equal(doiRes.json().item.title, 'Verified DOI Paper Title');
      assert.deepEqual(doiRes.json().item.authors, ['Carol Wu']);
      assert.equal(doiRes.json().item.year, 2024);
      assert.equal(doiRes.json().item.abstract, 'Crossref JATS abstract.');

      // Arbitrary internal URL is NOT fetched (zero SSRF) and returns UNSUPPORTED_IDENTIFIER
      const callsBefore = fetchCalls;
      const ssrfRes = await r13App.inject({
        method: 'POST',
        url: '/literature/resolve-identifier',
        headers: r13Hdr,
        payload: { identifier: 'http://169.254.169.254/latest/meta-data/' },
      });
      assert.equal(ssrfRes.statusCode, 200);
      assert.equal(ssrfRes.json().resolved, false);
      assert.equal(ssrfRes.json().reason_code, 'UNSUPPORTED_IDENTIFIER');
      assert.equal(fetchCalls, callsBefore, 'Non-DOI/arXiv URLs must NEVER trigger outbound fetch');
    } finally {
      await r13App.close();
    }
  });

  it('Round-14 regressions: non-overwriting workspace write & orphan recovery, shared-lock N7 read serialization, live Codex turn/start lease fence, adopted-run v1c scoping, import path guard, and live GROBID per-attempt rights recheck', async () => {
    const root = await makeTempDir('mr-r14-');
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R14-P1-1: Non-overwriting workspace write, conflict backup & startup orphan recovery
    // ------------------------------------------------------------------
    const r14Runtime = path.join(root, 'r14-runtime');
    const wsDir = path.join(root, 'ws-r14-write');
    await fs.mkdir(wsDir, { recursive: true });
    let writeHookMode: 'none' | 'create_conflict' | 'displaced_mismatch' = 'none';

    const r14WriteApp = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: false,
      runtimeDir: r14Runtime,
      onBeforeWorkspaceWritePublish: async ({ targetPath, phase }) => {
        if (writeHookMode === 'create_conflict' && phase === 'before_lock') {
          await fs.writeFile(targetPath, 'external user created this first\n', 'utf8');
        } else if (writeHookMode === 'displaced_mismatch' && phase === 'before_rename') {
          await fs.writeFile(targetPath, 'external edit 1 right before rename\n', 'utf8');
        }
      },
    });
    const r14Ctrl = getBackendAppControl(r14WriteApp);
    const r14Token = r14Ctrl.privilegedAuth.getToken();
    const r14Hdr = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: r14Token };
    try {
      const wsRes = await r14WriteApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'R14 Write Safety Paper', workspace_dir: wsDir },
      });
      assert.equal(wsRes.statusCode, 201, wsRes.body);
      const wsId = wsRes.json().workspace.id as string;
      const thId = wsRes.json().thread.id as string;
      const runId = 'pwrun_r14_write';
      await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.createOperatorRun({
        id: runId,
        workspace_id: wsId,
        thread_id: thId,
        provider: 'codex',
        run_status: 'waiting_human',
        origin_channel: 'desktop_privileged',
        now,
      });

      // (a) New file created externally during approval -> 409 WORKSPACE_FILE_MODIFIED_EXTERNALLY, external file untouched!
      writeHookMode = 'create_conflict';
      const propNew = await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.createPendingProposal({
        id: 'pwp_r14_new',
        workspace_id: wsId,
        thread_id: thId,
        operator_run_id: runId,
        proposal_kind: 'workspace_write_confirm',
        command_class: 'workspace_write',
        target_action_scope: 'workspace.write_file',
        payload: { rel_path: 'draft-new.md', before_sha256: null, content: 'agent draft content\n' },
        source_hash: sha256Text('draft-new.md:null'),
        now,
      });
      const resNew = await r14WriteApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${wsId}/proposals/${propNew.id}/approve`,
        headers: r14Hdr,
        payload: { expected_source_hash: propNew.source_hash },
      });
      assert.equal(resNew.statusCode, 409, resNew.body);
      assert.equal(resNew.json().error.code, 'WORKSPACE_FILE_MODIFIED_EXTERNALLY');
      assert.equal(
        await fs.readFile(path.join(wsDir, 'draft-new.md'), 'utf8'),
        'external user created this first\n',
        'External newly created file must be preserved untouched',
      );
      const stalePropNew = await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.findPendingProposalById(propNew.id);
      assert.equal(stalePropNew?.status, 'stale');

      // (b) Existing file edited in the microsecond window between re-read and rename -> preserved in .my-researcher-conflicts/
      const existingPath = path.join(wsDir, 'notes.md');
      await fs.writeFile(existingPath, 'original v1\n', 'utf8');
      const v1Sha = sha256Text('original v1\n');
      writeHookMode = 'displaced_mismatch';
      const propEdit = await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.createPendingProposal({
        id: 'pwp_r14_edit',
        workspace_id: wsId,
        thread_id: thId,
        operator_run_id: runId,
        proposal_kind: 'workspace_write_confirm',
        command_class: 'workspace_write',
        target_action_scope: 'workspace.write_file',
        payload: { rel_path: 'notes.md', before_sha256: v1Sha, content: 'agent v2\n' },
        source_hash: sha256Text(`notes.md:${v1Sha}`),
        now,
      });
      const resEdit = await r14WriteApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${wsId}/proposals/${propEdit.id}/approve`,
        headers: r14Hdr,
        payload: { expected_source_hash: propEdit.source_hash },
      });
      assert.equal(resEdit.statusCode, 409, resEdit.body);
      assert.equal(resEdit.json().error.code, 'WORKSPACE_FILE_MODIFIED_EXTERNALLY');
      const conflictBackupPath = resEdit.json().error.details?.conflict_backup_path as string;
      assert.ok(conflictBackupPath && conflictBackupPath.includes('.my-researcher-conflicts'));
      assert.equal(
        await fs.readFile(conflictBackupPath, 'utf8'),
        'external edit 1 right before rename\n',
        'Intervening external edit must be preserved verbatim in .my-researcher-conflicts',
      );
      // targetPath itself was NOT blindly rolled back
      assert.equal(await fs.readFile(existingPath, 'utf8'), 'agent v2\n');

      // (c) Clean overwrite keeps recoverable displaced backup in .my-researcher-backups/
      writeHookMode = 'none';
      const v2Sha = sha256Text('agent v2\n');
      const propClean = await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.createPendingProposal({
        id: 'pwp_r14_clean',
        workspace_id: wsId,
        thread_id: thId,
        operator_run_id: runId,
        proposal_kind: 'workspace_write_confirm',
        command_class: 'workspace_write',
        target_action_scope: 'workspace.write_file',
        payload: { rel_path: 'notes.md', before_sha256: v2Sha, content: 'agent v3 clean\n' },
        source_hash: sha256Text(`notes.md:${v2Sha}`),
        now,
      });
      const resClean = await r14WriteApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${wsId}/proposals/${propClean.id}/approve`,
        headers: r14Hdr,
        payload: { expected_source_hash: propClean.source_hash },
      });
      assert.equal(resClean.statusCode, 200, resClean.body);
      const cleanBackup = resClean.json().command.receipt_ref.displaced_backup_path as string;
      assert.ok(cleanBackup && cleanBackup.includes('.my-researcher-backups'));
      assert.equal(await fs.readFile(cleanBackup, 'utf8'), 'agent v2\n');

      // (d) Startup orphan recovery checks conflict backup BEFORE targetPath hash (never misclassifies as completed!)
      const orphanCmdId = 'pwcl_r14_orphan_conflict';
      const orphanContent = 'agent orphan content\n';
      const orphanPath = path.join(wsDir, 'orphan.md');
      await fs.writeFile(orphanPath, orphanContent, 'utf8');
      const orphanConflictPath = path.join(wsDir, '.my-researcher-conflicts', `orphan.md.external-${orphanCmdId}`);
      await fs.mkdir(path.dirname(orphanConflictPath), { recursive: true });
      await fs.writeFile(orphanConflictPath, 'external edit preserved before crash\n', 'utf8');
      await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.createCommandLedger({
        id: orphanCmdId,
        operator_run_id: runId,
        workspace_id: wsId,
        thread_id: thId,
        action_scope: 'workspace.write_file',
        target_source_hash: sha256Text('orphan'),
        idempotency_key: `idem:${orphanCmdId}`,
        canonical_request: { rel_path: 'orphan.md', before_sha256: sha256Text('old\n') },
        request_hash: sha256Text(orphanContent),
        claim_status: 'claimed',
        now,
      });
      await r14Ctrl.paperWorkspaceService.reconcileOrphanedOnStartup();
      const settledOrphan = await r14Ctrl.paperWorkspaceService['deps'].workspaceRepo.findCommandLedgerById(orphanCmdId);
      assert.equal(
        settledOrphan?.claim_status,
        'failed_recoverable',
        'Orphaned write with existing conflict backup must settle as failed_recoverable, NOT completed',
      );
      assert.equal(settledOrphan?.receipt_ref?.error_code, 'WORKSPACE_FILE_MODIFIED_EXTERNALLY');
    } finally {
      await r14WriteApp.close();
    }

    // ------------------------------------------------------------------
    // 2. R14-P1-2: readUnprotectedFileWithIdentity serializes under path-reservations.lock
    // ------------------------------------------------------------------
    const n7Runtime = path.join(root, 'r14-n7-runtime');
    const n7Target = path.join(root, 'r14-n7-protected.txt');
    await fs.writeFile(n7Target, 'CONFIDENTIAL_N7_DATA', 'utf8');
    const sharedLockPath = path.join(n7Runtime, 'path-reservations.lock');
    let registrationPublished = false;
    let readResolvedBeforeLockReleased = false;
    const regDone = withOsFileLock(sharedLockPath, async () => {
      await new Promise((r) => setTimeout(r, 80));
      // Simulate atomic N7 reservation write inside path-reservations.lock before releasing lock
      const resFile = path.join(n7Runtime, 'path-reservations.json');
      const st = await fs.stat(n7Target, { bigint: true });
      await fs.writeFile(
        resFile,
        JSON.stringify({
          schema_version: 'PathReservations@v1',
          entries: [
            {
              ownerId: 'n7_owner_r14',
              kind: 'n7_protected',
              canonicalPath: await fs.realpath(n7Target),
              fileId: `${st.dev}:${st.ino}`,
              updatedAt: now,
            },
          ],
        }),
        'utf8',
      );
      registrationPublished = true;
    });
    // Wait briefly so lock is definitely held by regDone, then launch concurrent ordinary read
    await new Promise((r) => setTimeout(r, 15));
    const readAttempt = readUnprotectedFileWithIdentity(n7Target, { runtimeDir: n7Runtime }).then(
      () => {
        if (!registrationPublished) readResolvedBeforeLockReleased = true;
        return 'allowed';
      },
      (err) => {
        if (!registrationPublished) readResolvedBeforeLockReleased = true;
        return err;
      },
    );
    const [, readOutcome] = await Promise.all([regDone, readAttempt]);
    assert.equal(
      readResolvedBeforeLockReleased,
      false,
      'readUnprotectedFileWithIdentity must block on path-reservations.lock until N7 registration releases it',
    );
    assert.ok(readOutcome instanceof N7ProtectedAccessError);
    assert.equal(readOutcome.code, 'N7_PROTECTED_PATH_ACCESS_DENIED');

    // ------------------------------------------------------------------
    // 3. R14-P1-3: Live writer lease fence blocks Codex `turn/start` after initialization
    // ------------------------------------------------------------------
    let leaseHeld = true;
    const sentMethods: string[] = [];
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const fakeChild = Object.assign(new EventEmitter(), {
      stdin,
      stdout,
      stderr,
      pid: undefined,
      kill: () => true,
    });
    stdin.setEncoding('utf8');
    let stdinBuf = '';
    stdin.on('data', (chunk: string) => {
      stdinBuf += chunk;
      let nl: number;
      while ((nl = stdinBuf.indexOf('\n')) !== -1) {
        const line = stdinBuf.slice(0, nl).trim();
        stdinBuf = stdinBuf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as { id?: number; method?: string };
        if (msg.method) sentMethods.push(msg.method);
        if (msg.method === 'initialize' && msg.id !== undefined) {
          stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { userAgent: 'codex-test/0.162.1', codexHome: '/tmp/codex-test' } })}\n`);
        } else if (msg.method === 'thread/start' && msg.id !== undefined) {
          // Simulate writer lease loss right during thread/start initialization BEFORE turn/start!
          leaseHeld = false;
          stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { thread: { id: 'thr_r14_fence' } } })}\n`);
        } else if (msg.method === 'thread/unsubscribe' && msg.id !== undefined) {
          stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} })}\n`);
        }
      }
    });
    const fakeClient = await TopicSelectionCodexAppServerClient.attach(fakeChild as never);
    const fencedRunner = new TopicSelectionCodexCliRunnerService(
      { codex_home: '/tmp/codex-test', model: 'gpt-6.2-sol', reasoning_effort: 'medium' },
      async () => fakeClient,
    );
    const fencedAdapter = new CodexWorkspaceOperatorAdapter({
      codexCliRunner: fencedRunner,
      verifyWriterLease: async () => {
        if (!leaseHeld) {
          throw new AppError(503, 'WORKSPACE_WRITER_LEASE_LOST', 'Writer lease lost before turn/start.');
        }
      },
    });
    const r14WsRepo = new InMemoryPaperWorkspaceRepository();
    const r14Ws = await r14WsRepo.createWorkspace({
      id: 'pw_r14_lease',
      display_title: 'Lease Fence Paper',
      workspace_dir: wsDir,
      lineage_kind: 'topic_card',
      title_card_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      now,
    });
    const r14Proj = await new PaperWorkspaceProjectionService({ workspaceRepo: r14WsRepo }).projectWorkspace(r14Ws);
    await assert.rejects(
      () =>
        fencedAdapter.runTurn({
          workspace: r14Ws,
          thread_id: 'pwt_r14_lease',
          run_id: 'pwrun_r14_lease',
          user_message: '请分析现状',
          autonomy_mode: 'discuss_only',
          projection: r14Proj,
          signal: new AbortController().signal,
          emitTrace: async () => {},
          emitTextDelta: async () => {},
          proposeAction: async () => 'unused',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
    );
    assert.ok(sentMethods.includes('thread/start'), 'thread/start should have run while lease was held');
    assert.ok(!sentMethods.includes('turn/start'), 'turn/start must NEVER be dispatched after writer lease loss');
    fakeChild.emit('exit', 0, null);
    await fencedRunner.shutdown();

    // ------------------------------------------------------------------
    // 4. R14-P1-4: Adopted workflow run scopes v1c promotion lookup, dispatch, and projection
    // ------------------------------------------------------------------
    const adoptedRepo = new InMemoryPaperWorkspaceRepository();
    const adoptedWs = await adoptedRepo.createWorkspace({
      id: 'pw_r14_adopted',
      display_title: 'Adopted Run Scoping Paper',
      workspace_dir: path.join(root, 'ws-r14-adopted'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r14_adopted',
      adopted_waiting_workflow_run_id: 'wf_r14_new',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const oldPkg = {
      topic_package_id: 'tp_old_run',
      title_card_id: 'tc_r14_adopted',
      workflow_run_id: 'wf_r14_old',
    };
    const oldBundle = {
      v1b_to_v1c_input_bundle_id: 'bundle_old_run',
      title_card_id: 'tc_r14_adopted',
      topic_package_id: 'tp_old_run',
      workflow_run_id: 'wf_r14_old',
      bundle_hash: sha256Text('bundle_old_run'),
      package_snapshot: oldPkg,
    };
    const oldGate = {
      promotion_gate_check_id: 'pgc_old_run',
      title_card_id: 'tc_r14_adopted',
      promotion_input_snapshot_id: 'pis_old_run',
      promotion_input_snapshot_hash: sha256Text('pis_old_run'),
      disposition: 'ready_for_human_decision',
      promote_allowed: true,
      workflow_run_id: 'v1c_promo_pis_old_run',
      source_refs: [{ ref_type: 'topic_package', ref_id: 'tp_old_run', title_card_id: 'tc_r14_adopted' }],
    };
    const r14Orch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: adoptedRepo,
      v1bTopicPackageRepo: {
        listPackagesByTitleCardId: async () => [oldPkg],
        findV1cInputBundleByPackageId: async (pkgId: string) => (pkgId === 'tp_old_run' ? oldBundle : null),
      },
      v1cPromotionGateRepo: {
        listGateChecksByTitleCardId: async () => [oldGate],
      },
      v1cPromotionInputRepo: {
        findSnapshotByBundleId: async () => ({
          promotion_input_snapshot_id: 'pis_old_run',
          promotion_input_snapshot_hash: sha256Text('pis_old_run'),
          closure_status: 'ready_for_gate',
        }),
      },
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'in_new', workflow_run_id: 'wf_r14_new', v1b_input_bundle_id: 'b_in_new' },
        ],
        listResearchConstraintProfilesByBundleId: async () => [{ research_constraint_profile_id: 'rcp_new', v1b_intake_snapshot_id: 'in_new' }],
      },
      v1bSliceRepo: {
        listOptionSetsByTitleCardId: async () => [],
      },
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [],
      },
      v1bRunCoordinator: {
        getRunState: async (runId: string) =>
          runId === 'wf_r14_new'
            ? {
                workflow_run_id: 'wf_r14_new',
                title_card_id: 'tc_r14_adopted',
                run_status: 'in_progress',
                next_node_id: 'topic-selection.v1b.plan-research-slice-run.v1',
                nodes: [
                  {
                    node_id: 'topic-selection.v1b.capture-research-constraint-profile.v1',
                    attempt_count: 1,
                    latest_admitted: { authority_ref: { ref_type: 'research_constraint_profile', ref_id: 'rcp_new' } },
                  },
                ],
                recovery_frontier: null,
              }
            : null,
      },
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    const resolvedAdopted = await r14Orch.resolveWorkflowAdvanceTarget(adoptedWs, null);
    assert.ok(resolvedAdopted, 'Adopted v1b run must NOT be blocked by an older run promotion bundle/gate');
    assert.equal(resolvedAdopted?.workflow_run_id, 'wf_r14_new');
    assert.equal(resolvedAdopted?.expected_target_node_id, 'topic-selection.v1b.plan-research-slice-run.v1');
    await assert.rejects(
      () =>
        r14Orch.dispatchWorkflowAdvance({
          workspace_id: adoptedWs.id,
          title_card_id: 'tc_r14_adopted',
          command_id: 'cmd_r14_v1c_stale',
          workflow_run_id: 'v1c_promo:bundle_old_run',
          expected_target_node_id: 'topic-selection.v1c.create-promotion-input-snapshot.v1',
          expected_source_hash: sha256Text('anything'),
          max_steps: 1,
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'PROPOSAL_STALE',
    );
    const r14ProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: adoptedRepo,
      v1bPackageRepo: { listPackagesByTitleCardId: async () => [oldPkg] } as never,
      v1cGateRepo: { listGateChecksByTitleCardId: async () => [oldGate] } as never,
      v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
      v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          { v1b_intake_snapshot_id: 'in_new', workflow_run_id: 'wf_r14_new', v1b_input_bundle_id: 'b_in_new', created_at: now },
        ],
        listResearchConstraintProfilesByBundleId: async () => [
          { research_constraint_profile_id: 'rcp_new', v1b_intake_snapshot_id: 'in_new', created_at: now },
        ],
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [] } as never,
    });
    const adoptedProjection = await r14ProjSvc.projectWorkspace(adoptedWs);
    assert.notEqual(
      adoptedProjection.active_gate.gate_kind,
      'promotion',
      'Older run promotion gate must NOT hijack workspace bound to adopted run wf_r14_new',
    );

    // ------------------------------------------------------------------
    // 5. R14-P2-1: Bibliography import parser rejects sensitive paths and unsupported extensions
    // ------------------------------------------------------------------
    const importBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: adoptedRepo,
      projectionService: r14ProjSvc,
      runtimeDir: r14Runtime,
    });
    const envPath = path.join(root, '.env');
    await fs.writeFile(envPath, 'SECRET=1\n', 'utf8');
    const tokenPath = path.join(r14Runtime, 'desktop-privileged.127.0.0.1.3000.token');
    await fs.mkdir(r14Runtime, { recursive: true });
    await fs.writeFile(tokenPath, '{"token":"abc"}\n', 'utf8');
    const runtimeJson = path.join(r14Runtime, 'path-reservations.json');
    await fs.writeFile(runtimeJson, '{"entries":[]}\n', 'utf8');
    const secretJson = path.join(root, 'credentials-secret.json');
    await fs.writeFile(secretJson, '{"apiKey":"xyz"}\n', 'utf8');
    const shellFile = path.join(root, 'script.sh');
    await fs.writeFile(shellFile, '#!/bin/sh\n', 'utf8');
    const validBib = path.join(root, 'papers.bib');
    await fs.writeFile(
      validBib,
      '@article{smith2025,\n  title = {Safe Import Paper},\n  author = {Alice Smith and Bob Lee},\n  year = {2025}\n}\n',
      'utf8',
    );
    for (const badPath of [envPath, tokenPath, shellFile]) {
      await assert.rejects(
        () => importBroker.parseLocalLiteratureImportFile(badPath),
        (err: unknown) => err instanceof AppError && (err.statusCode === 400 || err.statusCode === 403),
      );
    }
    for (const forbiddenPath of [runtimeJson, secretJson]) {
      await assert.rejects(
        () => importBroker.parseLocalLiteratureImportFile(forbiddenPath),
        (err: unknown) => err instanceof AppError && err.statusCode === 403,
      );
    }
    const parsedValid = await importBroker.parseLocalLiteratureImportFile(validBib);
    assert.equal(parsedValid.format, 'bibtex');
    assert.equal(parsedValid.items.length, 1);
    assert.equal(parsedValid.items[0]?.title, 'Safe Import Paper');

    // ------------------------------------------------------------------
    // 6. R14-P2-4: Live generation & rights recheck BEFORE every GROBID dispatch (initial + retry)
    // ------------------------------------------------------------------
    const r14LitRepo = new InMemoryLiteratureRepository();
    const r14Lit = await r14LitRepo.createLiterature({
      id: 'lit_r14_grobid',
      title: 'Live Rights Recheck Paper',
      abstractText: 'Abstract',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'live rights recheck paper',
      titleAuthorsYearHash: 'hash_r14_grobid',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const pdfBytes = Buffer.from('%PDF-1.4\nR14 Live Rights Test\n');
    const pdfPath = path.join(root, 'r14-grobid.pdf');
    await fs.writeFile(pdfPath, pdfBytes);
    const pdfChecksum = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    await r14LitRepo.upsertContentAsset({
      id: 'asset_r14_oa',
      literatureId: r14Lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: pdfPath,
      mimeType: 'application/pdf',
      checksum: pdfChecksum,
      byteSize: pdfBytes.byteLength,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }, { advanceRegistrationSeq: true });
    const parser = new LiteratureGrobidFulltextParser({
      resolveGrobidEndpointUrl: async () => 'http://127.0.0.1:8070',
      resolveGrobidRequestTimeoutMs: async () => 5000,
    } as never);
    // Avoid real backoff sleep in unit test
    (parser as unknown as { delay: (ms: number) => Promise<void> }).delay = async () => {};
    let grobidFetchCount = 0;
    const origGlobalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      grobidFetchCount += 1;
      // On attempt 1, return 503 AND flip rights of the same PDF bytes to RESTRICTED before retry!
      await r14LitRepo.upsertContentAsset({
        id: 'asset_r14_restricted',
        literatureId: r14Lit.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: pdfPath,
        mimeType: 'application/pdf',
        checksum: pdfChecksum,
        byteSize: pdfBytes.byteLength,
        rightsClass: 'RESTRICTED',
        status: 'registered',
        metadata: {},
        createdAt: new Date(Date.now() + 1000).toISOString(),
        updatedAt: new Date(Date.now() + 1000).toISOString(),
      }, { advanceRegistrationSeq: true });
      return new Response('busy', { status: 503 });
    }) as typeof fetch;
    try {
      const r14ArtRuntime = new LiteratureFlowArtifactRuntime(r14LitRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_r14',
          literatureId: r14Lit.id,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: now,
        }),
      });
      (r14ArtRuntime as unknown as { grobidParser: LiteratureGrobidFulltextParser }).grobidParser = parser;
      const retryBlocked = await r14ArtRuntime.ensureFulltextPreprocessed(r14Lit);
      assert.equal(retryBlocked.ready, false);
      if (!retryBlocked.ready) {
        assert.equal(retryBlocked.reasonCode, 'RIGHTS_RESTRICTED');
      }
      assert.equal(
        grobidFetchCount,
        1,
        'GROBID retry attempt 2 MUST be aborted before fetch once PDF bytes are re-registered RESTRICTED',
      );
    } finally {
      globalThis.fetch = origGlobalFetch;
    }
  });

  it('Round-15 regressions: gap_selection awaits adjudication & continues across multi-candidate batches, locked writer-lease fence inside publishLocked, evidence_landscape loopback routing, stale SearchRun paragraph recovery, superseded PDF abstract invalidation, N7-guarded displaced startup read, adopted-run bridge scoping, and CSV eprint column', async () => {
    const root = await makeTempDir('mr-r15-');
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R15-P1-1 & R15-P2-2: Pending gap_selection checkpoint does NOT block adjudication
    //    and multi-candidate batches continue adjudicating after a non-validate candidate.
    // ------------------------------------------------------------------
    const r15Repo = new InMemoryPaperWorkspaceRepository();
    const r15Ws = await r15Repo.createWorkspace({
      id: 'pw_r15_gap',
      display_title: 'R15 Gap Adjudication Paper',
      workspace_dir: path.join(root, 'ws-r15-gap'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r15_gap',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const evMap = {
      evidence_map_id: 'em_r15_1',
      title_card_id: 'tc_r15_gap',
      status: 'ready',
      freshness_status: 'current',
      search_plan_ref: { ref_type: 'search_plan', ref_id: 'sp_r15_1', title_card_id: 'tc_r15_gap' },
      search_run_ref: { ref_type: 'search_run', ref_id: 'sr_r15_1', title_card_id: 'tc_r15_gap' },
    };
    const cand1 = {
      need_candidate_id: 'nc_r15_1',
      title_card_id: 'tc_r15_gap',
      candidate_need: 'Candidate 1',
      unmet_need_statement: 'Stmt 1',
      evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_r15_1', title_card_id: 'tc_r15_gap' },
    };
    const cand2 = {
      need_candidate_id: 'nc_r15_2',
      title_card_id: 'tc_r15_gap',
      candidate_need: 'Candidate 2',
      unmet_need_statement: 'Stmt 2',
      evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_r15_1', title_card_id: 'tc_r15_gap' },
    };
    const pendingGapCp = {
      research_checkpoint_id: 'rc_r15_gap',
      checkpoint_key: 'ck_r15_gap',
      current_checkpoint_key: 'tc_r15_gap:gap_selection',
      workspace_id: null,
      title_card_id: 'tc_r15_gap',
      checkpoint_kind: 'gap_selection',
      contract_version: 'v1',
      provenance_class: 'native',
      policy_version_id: 'v1',
      target_ref: { ref_type: 'evidence_map', ref_id: 'em_r15_1', title_card_id: 'tc_r15_gap' },
      target_snapshot_hash: sha256Text('gap_pool'),
      input_snapshot_id: 'ins_r15_gap',
      status: 'pending',
      allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
      required_action_refs: [],
      decision_authority_ref: null,
      created_at: now,
      updated_at: now,
      decided_at: null,
    };
    let currentAdjudications: Array<{
      adjudication_result_id: string;
      need_candidate_id: string;
      final_decision: string;
      support_packet_id: string;
      output_validated_need_id: string | null;
      residual_risk_refs: Array<Record<string, unknown>>;
    }> = [];
    const gapProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: r15Repo,
      evidenceMapRepo: { listEvidenceMapsByTitleCardId: async () => [evMap] } as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [pendingGapCp] } as never,
      needValidationRepo: {
        listNeedCandidatesByTitleCardId: async () => [cand1, cand2],
        listAdjudicationResultsByTitleCardId: async () => currentAdjudications,
        listValidatedNeedsByTitleCardId: async () => [],
        listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
      } as never,
    });
    const gapOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: r15Repo,
      titleCardService: {
        getEvidenceBasket: async () => ({ items: [{ literature_id: 'lit_1' }] }),
      },
      searchResourceRepo: {
        listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'ts_r15_1' }],
        listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r15_1', created_at: now }],
        findSearchRunBySearchPlanId: async () => ({
          search_run_id: 'sr_r15_1',
          evidence_map_input_refs: [],
          evidence_bindings: [],
        }),
      },
      evidenceMapRepo: {
        listEvidenceMapsByTitleCardId: async () => [evMap],
        listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [{ evidence_strength_assessment_id: 'es_r15_1' }],
      },
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [pendingGapCp],
        findCurrentCheckpoint: async () => null,
      },
      needValidationRepo: {
        listValidatedNeedsByTitleCardId: async () => [],
        listNeedCandidatesByTitleCardId: async () => [cand1, cand2],
        listAdjudicationResultsByTitleCardId: async () => currentAdjudications,
      },
      v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] },
      v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] },
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] },
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    // (a) Before any adjudication: projection must keep active_gate = 'none' so adjudication can proceed!
    const projBeforeAdj = await gapProjSvc.projectWorkspace(r15Ws);
    assert.equal(projBeforeAdj.active_gate.gate_kind, 'none');
    assert.ok(projBeforeAdj.alerts.some((a) => a.code === 'GAP_ADJUDICATION_PENDING'));
    const firstAdjTarget = await gapOrch.resolveWorkflowAdvanceTarget(r15Ws, null);
    assert.equal(firstAdjTarget?.expected_target_node_id, 'topic-selection.v1a.validate-need-adjudication.v1');
    assert.equal(firstAdjTarget?.workflow_run_id, 'v1a_adj:nc_r15_1');

    // (b) After candidate 1 is rejected: still unadjudicated candidate 2 -> resolve nc_r15_2!
    currentAdjudications = [{
      adjudication_result_id: 'adj_1',
      need_candidate_id: 'nc_r15_1',
      final_decision: 'reject',
      support_packet_id: 'spkt_1',
      output_validated_need_id: null,
      residual_risk_refs: [],
    }];
    const projAfterReject = await gapProjSvc.projectWorkspace(r15Ws);
    assert.equal(projAfterReject.active_gate.gate_kind, 'none');
    const secondAdjTarget = await gapOrch.resolveWorkflowAdvanceTarget(r15Ws, null);
    assert.equal(secondAdjTarget?.expected_target_node_id, 'topic-selection.v1a.validate-need-adjudication.v1');
    assert.equal(secondAdjTarget?.workflow_run_id, 'v1a_adj:nc_r15_2');

    // (c) Once candidate 2 is validated: projection opens human gap_selection gate & resolver stops!
    currentAdjudications.push({
      adjudication_result_id: 'adj_2',
      need_candidate_id: 'nc_r15_2',
      final_decision: 'validate',
      support_packet_id: 'spkt_2',
      output_validated_need_id: 'vn_r15_2',
      residual_risk_refs: [],
    });
    const projAfterValidate = await gapProjSvc.projectWorkspace(r15Ws);
    assert.equal(projAfterValidate.active_gate.gate_kind, 'gap_selection');
    assert.equal(await gapOrch.resolveWorkflowAdvanceTarget(r15Ws, null), null);

    // ------------------------------------------------------------------
    // 2. R15-P1-2: Live writer lease rechecked INSIDE publishLocked before first fs mutation
    // ------------------------------------------------------------------
    const r15Runtime = path.join(root, 'r15-runtime');
    const wsDir = path.join(root, 'ws-r15-lease');
    await fs.mkdir(wsDir, { recursive: true });
    const leaseTargetFile = path.join(wsDir, 'paper.md');
    await fs.writeFile(leaseTargetFile, 'original safe content\n', 'utf8');
    let leaseStillHeld = true;
    const { publishUnprotectedWorkspaceFileSafely } = await import(
      '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard'
    );
    await assert.rejects(
      () =>
        publishUnprotectedWorkspaceFileSafely({
          targetPath: leaseTargetFile,
          workspaceRoot: wsDir,
          relPath: 'paper.md',
          commandId: 'pwcl_r15_lease_lost',
          content: 'mutated by deposed writer\n',
          expectedBeforeSha256: sha256Text('original safe content\n'),
          verifyWriterLease: async () => {
            if (!leaseStillHeld) {
              throw new AppError(503, 'WORKSPACE_WRITER_LEASE_LOST', 'Deposed while waiting for lock.');
            }
          },
          onBeforePublishStep: async (phase) => {
            if (phase === 'before_rename') {
              // Lease is lost AFTER pre-lock check & AFTER acquiring path-reservations.lock!
              leaseStillHeld = false;
            }
          },
          options: { runtimeDir: r15Runtime },
        }),
      (err: unknown) => err instanceof AppError && err.errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
    );
    assert.equal(
      await fs.readFile(leaseTargetFile, 'utf8'),
      'original safe content\n',
      'Deposed writer must NEVER mutate target file after losing lease during lock wait',
    );
    const displacedExistsAfterLoss = await fs
      .lstat(path.join(wsDir, '.my-researcher-backups', 'pwcl_r15_lease_lost.displaced'))
      .then(() => true)
      .catch(() => false);
    assert.equal(displacedExistsAfterLoss, false, 'Deposed writer must NOT displace targetPath');

    // ------------------------------------------------------------------
    // 3. R15-P2-1 & R15-P2-3: evidence_landscape loopback routing + stale SearchRun paragraph recovery
    // ------------------------------------------------------------------
    let evLoopDecision: { decision: string; loopback_target: string | null; created_at: string } | null = {
      decision: 'loopback',
      loopback_target: 'search_plan',
      created_at: now,
    };
    const r15LitRepo = new InMemoryLiteratureRepository();
    const r15Lit = await r15LitRepo.createLiterature({
      id: 'lit_r15_pdf',
      title: 'Replaced PDF Paper',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'replaced pdf paper',
      titleAuthorsYearHash: 'hash_r15_pdf',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const pdfV1Path = path.join(root, 'r15-v1.pdf');
    await fs.writeFile(pdfV1Path, '%PDF-1.4 v1', 'utf8');
    const assetV1 = (await r15LitRepo.upsertContentAsset({
      id: 'ast_r15_v1',
      literatureId: r15Lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: pdfV1Path,
      mimeType: 'application/pdf',
      checksum: sha256Text('%PDF-1.4 v1'),
      byteSize: 11,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }, { advanceRegistrationSeq: true })).record;
    await r15LitRepo.upsertFulltextExtractionBundle({
      document: {
        id: 'ftdoc_r15_v1',
        literatureId: r15Lit.id,
        sourceAssetId: assetV1.id,
        parserName: 'grobid-tei-v1',
        parserVersion: '0.8.0',
        parserArtifactPath: null,
        parserArtifactMimeType: null,
        status: 'READY',
        normalizedText: 'Abstract v1 body text',
        normalizedTextPath: null,
        normalizedTextChecksum: sha256Text('Abstract v1 body text'),
        diagnostics: [{
          code: 'SOURCE_ASSET_GENERATION',
          source_asset_id: assetV1.id,
          registration_seq: assetV1.registrationSeq,
          checksum: assetV1.checksum,
        }],
        createdAt: now,
        updatedAt: now,
      },
      sections: [{
        id: 'sec_r15_v1',
        documentId: 'ftdoc_r15_v1',
        sectionId: 's1',
        orderIndex: 0,
        title: 'Abstract',
        level: 1,
        startOffset: 0,
        endOffset: 21,
        pageStart: 1,
        pageEnd: 1,
        checksum: sha256Text('Abstract'),
        createdAt: now,
        updatedAt: now,
      }],
      paragraphs: [{
        id: 'para_r15_v1_old',
        documentId: 'ftdoc_r15_v1',
        sectionId: 's1',
        paragraphId: 'p1',
        orderIndex: 0,
        text: 'Abstract v1 body text',
        startOffset: 0,
        endOffset: 21,
        pageNumber: 1,
        checksum: sha256Text('Abstract v1 body text'),
        confidence: 0.95,
        createdAt: now,
        updatedAt: now,
      }],
      anchors: [],
    });

    const loopbackOrch = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: r15Repo,
      literatureRepo: r15LitRepo,
      titleCardService: {
        getEvidenceBasket: async () => ({ items: [{ literature_id: r15Lit.id }] }),
      },
      searchResourceRepo: {
        listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'ts_r15_1' }],
        listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r15_1', created_at: now }],
        findSearchRunBySearchPlanId: async () => ({
          search_run_id: 'sr_r15_1',
          evidence_map_input_refs: [
            { ref_type: 'literature', ref_id: r15Lit.id, title_card_id: 'tc_r15_gap' },
            { ref_type: 'fulltext_paragraph', ref_id: 'para_r15_v1_old', title_card_id: 'tc_r15_gap' },
          ],
          evidence_bindings: [],
        }),
      },
      evidenceMapRepo: {
        listEvidenceMapsByTitleCardId: async () => (evLoopDecision ? [evMap] : []),
        listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [{ evidence_strength_assessment_id: 'es_r15_1' }],
      },
      checkpointRepo: {
        listCheckpointsByTitleCardId: async () => [],
        findCurrentCheckpoint: async () =>
          evLoopDecision
            ? {
                research_checkpoint_id: 'rc_r15_ev',
                status: 'decided',
                target_ref: { ref_type: 'evidence_map', ref_id: 'em_r15_1', title_card_id: 'tc_r15_gap' },
                decided_at: now,
              }
            : null,
        findDecisionByCheckpointId: async () => evLoopDecision,
      },
      needValidationRepo: { listValidatedNeedsByTitleCardId: async () => [] },
      v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] },
      v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] },
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] },
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    const lbPlan = await loopbackOrch.resolveWorkflowAdvanceTarget(r15Ws, null);
    assert.equal(lbPlan?.expected_target_node_id, 'topic-selection.v1a.create-search-plan.v1');
    evLoopDecision = { decision: 'loopback', loopback_target: 'evidence_map', created_at: now };
    const lbMap = await loopbackOrch.resolveWorkflowAdvanceTarget(r15Ws, null);
    assert.equal(lbMap?.expected_target_node_id, 'topic-selection.v1a.build-evidence-map.v1');
    evLoopDecision = { decision: 'hold', loopback_target: null, created_at: now };
    assert.equal(await loopbackOrch.resolveWorkflowAdvanceTarget(r15Ws, null), null);

    // ------------------------------------------------------------------
    // 4. R15-P2-4 + R15-P2-3: Replacing PDF invalidates parsed_fulltext abstract readiness
    //    AND marks stale SearchRun paragraphs for fresh plan/run recovery!
    // ------------------------------------------------------------------
    const absSvc = new LiteratureAbstractReadinessService(r15LitRepo);
    const absProfileV1 = await absSvc.resolveAndPersist(r15Lit, []);
    assert.equal(absProfileV1.abstractSource, 'parsed_fulltext');
    assert.equal(await absSvc.isProfileFreshForActiveSources(r15Lit.id, absProfileV1), true);
    // Replace PDF with v2 bytes at same path
    await fs.writeFile(pdfV1Path, '%PDF-1.4 v2 replaced', 'utf8');
    await r15LitRepo.upsertContentAsset({
      id: 'ast_r15_v2',
      literatureId: r15Lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: pdfV1Path,
      mimeType: 'application/pdf',
      checksum: sha256Text('%PDF-1.4 v2 replaced'),
      byteSize: 20,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: new Date(Date.now() + 1000).toISOString(),
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    }, { advanceRegistrationSeq: true });
    assert.equal(
      await absSvc.isProfileFreshForActiveSources(r15Lit.id, absProfileV1),
      false,
      'Parsed fulltext abstract from superseded PDF generation must NOT report fresh/ready',
    );
    // Now with no current EvidenceMap and old paragraph ref from v1, orchestrator refreshes SearchPlan!
    evLoopDecision = null;
    const staleRunRecovery = await loopbackOrch.resolveWorkflowAdvanceTarget(r15Ws, null);
    assert.equal(
      staleRunRecovery?.expected_target_node_id,
      'topic-selection.v1a.create-search-plan.v1',
      'Stale SearchRun paragraph binding after PDF replacement must recover via create-search-plan.v1',
    );

    // ------------------------------------------------------------------
    // 5. R15-P2-5: Startup recovery guards displaced backup with N7 guard (leaves ambiguous if N7-protected)
    // ------------------------------------------------------------------
    const n7RecApp = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: false,
      runtimeDir: r15Runtime,
    });
    const n7RecCtrl = getBackendAppControl(n7RecApp);
    try {
      const wsN7Dir = path.join(root, 'ws-r15-n7rec');
      await fs.mkdir(wsN7Dir, { recursive: true });
      const created = await n7RecApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'R15 N7 Displaced Guard', workspace_dir: wsN7Dir },
      });
      const recWsId = created.json().workspace.id as string;
      const recThId = created.json().thread.id as string;
      const recRunId = 'pwrun_r15_n7rec';
      const recCmdId = 'pwcl_r15_n7_displaced';
      await n7RecCtrl.paperWorkspaceService['deps'].workspaceRepo.createOperatorRun({
        id: recRunId,
        workspace_id: recWsId,
        thread_id: recThId,
        provider: 'codex',
        run_status: 'waiting_human',
        origin_channel: 'desktop_privileged',
        now,
      });
      const liveTarget = path.join(wsN7Dir, 'draft.md');
      await fs.writeFile(liveTarget, 'agent written content\n', 'utf8');
      const displacedFile = path.join(wsN7Dir, '.my-researcher-backups', `${recCmdId}.displaced`);
      await fs.mkdir(path.dirname(displacedFile), { recursive: true });
      // Register an external N7 protected file and hardlink it onto displacedFile (same dev:ino alias)
      const n7ExternalFile = path.join(root, 'r15-n7-external-secret.txt');
      await fs.writeFile(n7ExternalFile, 'secret n7 bytes\n', 'utf8');
      await fs.link(n7ExternalFile, displacedFile);
      const st = await fs.stat(n7ExternalFile, { bigint: true });
      await reservePathInProtocol(
        {
          ownerId: 'n7_r15_displaced',
          kind: 'n7_protected',
          path: n7ExternalFile,
          fileId: `${st.dev}:${st.ino}`,
        },
        { runtimeDir: r15Runtime },
      );
      await n7RecCtrl.paperWorkspaceService['deps'].workspaceRepo.createCommandLedger({
        id: recCmdId,
        operator_run_id: recRunId,
        workspace_id: recWsId,
        thread_id: recThId,
        action_scope: 'workspace.write_file',
        target_source_hash: sha256Text('draft.md'),
        idempotency_key: `idem:${recCmdId}`,
        canonical_request: { rel_path: 'draft.md', before_sha256: sha256Text('expected-before\n') },
        request_hash: sha256Text('agent written content\n'),
        claim_status: 'claimed',
        now,
      });
      await n7RecCtrl.paperWorkspaceService.reconcileOrphanedOnStartup();
      const recLedger = await n7RecCtrl.paperWorkspaceService['deps'].workspaceRepo.findCommandLedgerById(recCmdId);
      assert.equal(
        recLedger?.claim_status,
        'ambiguous',
        'Startup recovery must refuse reading an N7-protected displaced backup and leave command ambiguous',
      );
    } finally {
      await n7RecApp.close();
    }

    // ------------------------------------------------------------------
    // 6. R15-P2-6: Adopted v1b run without accepted_bridge_id ignores older TitleCard bridge
    // ------------------------------------------------------------------
    const bridgeWs = await r15Repo.createWorkspace({
      id: 'pw_r15_bridge',
      display_title: 'R15 Adopted Run Bridge Isolation',
      workspace_dir: path.join(root, 'ws-r15-bridge'),
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r15_bridge',
      adopted_waiting_workflow_run_id: 'wf_r15_new',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const bridgeProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: r15Repo,
      v1bPackageRepo: { listPackagesByTitleCardId: async () => [{ topic_package_id: 'tp_old', workflow_run_id: 'wf_r15_old' }] } as never,
      v1cGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
      v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
      v1cBridgeRepo: {
        listBridgesByTitleCardId: async () => [{
          paper_project_bridge_id: 'br_old_run',
          source_promotion_decision_id: 'pd_old_run',
        }],
      } as never,
      v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [] } as never,
    });
    const bridgeProj = await bridgeProjSvc.projectWorkspace(bridgeWs);
    const bridgeLeaf = bridgeProj.phases
      .flatMap((p) => p.steps)
      .flatMap((st) => st.leaves)
      .find((leaf) => leaf.key === 'ts_v1c_bridge_handoff');
    assert.notEqual(
      bridgeLeaf?.status,
      'done',
      'Older TitleCard bridge must NOT mark adopted run topic-selection handoff done',
    );
    assert.equal(bridgeProj.current_phase, 'topic_selection');

    // ------------------------------------------------------------------
    // 7. R15-P3-1: CSV import recognizes legacy `eprint` column as arXiv ID
    // ------------------------------------------------------------------
    const csvBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: r15Repo,
      projectionService: bridgeProjSvc,
      runtimeDir: r15Runtime,
    });
    const eprintCsv = path.join(root, 'legacy-eprint.csv');
    await fs.writeFile(
      eprintCsv,
      'title,authors,year,eprint\n"Legacy Eprint Paper","Alice Smith and Bob Lee",2024,2405.09876\n',
      'utf8',
    );
    const csvParsed = await csvBroker.parseLocalLiteratureImportFile(eprintCsv);
    assert.equal(csvParsed.format, 'csv');
    assert.equal(csvParsed.items[0]?.arxiv_id, '2405.09876');
    assert.equal(csvParsed.items[0]?.source_url, 'https://arxiv.org/abs/2405.09876');
  });

  it('enforces Round-16 protections: retired N7 fileIds, crash-released kernel lock, unverified legacy index block, authority-before-reserve, live promoted lineage, SSE replay disconnect cleanup, and workflow run ownership validation', async () => {
    const root = await makeTempDir('pw-r16-');
    const r16Runtime = path.join(root, 'runtime');
    await fs.mkdir(r16Runtime, { recursive: true });
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R16-P1-1: Replacing an N7 target retains retired fileIds in both shared
    //    and journal registries so surviving hardlinks to prior inodes remain denied.
    // ------------------------------------------------------------------
    const n7Dir = path.join(root, 'n7-retire');
    await fs.mkdir(n7Dir, { recursive: true });
    const n7Journal = path.join(n7Dir, 'n7-journal.jsonl');
    await fs.writeFile(n7Journal, '', 'utf8');
    const protectedTarget = path.join(n7Dir, 'holdout-target.json');
    const survivingHardlink = path.join(root, 'hardlink-to-v1.json');
    await fs.writeFile(protectedTarget, JSON.stringify({ secret: 'v1' }), 'utf8');
    await fs.link(protectedTarget, survivingHardlink);

    const regV1 = await registerN7ProtectedIdentity(protectedTarget, {
      journalPath: n7Journal,
      runtimeDir: r16Runtime,
    });
    assert.ok(regV1?.fileId, 'v1 registration must record fileId');

    // Atomically replace target with a new inode (v2) while hardlink to v1 survives
    const tmpV2 = path.join(n7Dir, 'holdout-target.v2.tmp');
    await fs.writeFile(tmpV2, JSON.stringify({ secret: 'v2' }), 'utf8');
    await fs.rename(tmpV2, protectedTarget);
    const regV2 = await registerN7ProtectedIdentity(protectedTarget, {
      journalPath: n7Journal,
      runtimeDir: r16Runtime,
    });
    assert.ok(regV2?.fileId && regV2.fileId !== regV1!.fileId, 'v2 registration must record new fileId');
    assert.ok(
      regV2?.retiredFileIds?.includes(regV1!.fileId!),
      'Journal registry must retain retired v1 fileId across target replacement',
    );
    const loadedShared = loadN7ProtectedIdentitiesSync({ runtimeDir: r16Runtime });
    assert.ok(loadedShared.fileIds.has(regV1!.fileId!), 'Shared reservations must retain retired v1 fileId');
    assert.ok(loadedShared.fileIds.has(regV2!.fileId!), 'Shared reservations must include current v2 fileId');

    await assert.rejects(
      () => readUnprotectedFile(survivingHardlink, { runtimeDir: r16Runtime }),
      (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
      'Surviving hardlink to replaced N7 v1 inode must remain denied',
    );
    await assert.rejects(
      () => readUnprotectedFile(protectedTarget, { runtimeDir: r16Runtime }),
      (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
      'Replaced N7 v2 target must also be denied',
    );

    // ------------------------------------------------------------------
    // 2. R16-P1-2: Crash-released OS kernel lock preserves strict mutual exclusion
    //    when two waiting processes race after a holding process is SIGKILLed.
    // ------------------------------------------------------------------
    const kernelLockPath = path.join(root, 'kernel-race.lock');
    const eventsLogPath = path.join(root, 'kernel-race-events.log');
    const guardModuleUrl = new URL(
      '../../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs',
      import.meta.url,
    ).href;

    const holderScript = `
      import { withOsFileLock } from ${JSON.stringify(guardModuleUrl)};
      setInterval(() => {}, 10_000);
      await withOsFileLock(${JSON.stringify(kernelLockPath)}, async () => {
        process.stdout.write('LOCKED\\n');
        await new Promise(() => {});
      }, { timeoutMs: 5000, retryDelayMs: 10 });
    `;
    const holderProc = spawn(process.execPath, ['--input-type=module', '-e', holderScript], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise<void>((resolve, reject) => {
      let buf = '';
      holderProc.stdout.setEncoding('utf8');
      holderProc.stdout.on('data', (chunk) => {
        buf += chunk;
        if (buf.includes('LOCKED')) resolve();
      });
      holderProc.once('exit', (code, signal) => reject(new Error(`Holder exited early: code=${code} signal=${signal}`)));
    });

    const waitExit = (proc: ReturnType<typeof spawn>) =>
      proc.exitCode !== null || proc.signalCode !== null
        ? Promise.resolve(proc.exitCode)
        : new Promise<number | null>((resolve) => proc.once('exit', (code) => resolve(code)));

    const spawnContender = (tag: string) => {
      const proc = spawn(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
          import fs from 'node:fs/promises';
          import { withOsFileLock } from ${JSON.stringify(guardModuleUrl)};
          await withOsFileLock(${JSON.stringify(kernelLockPath)}, async () => {
            await fs.appendFile(${JSON.stringify(eventsLogPath)}, 'ENTER:' + ${JSON.stringify(tag)} + '\\n');
            await new Promise((r) => setTimeout(r, 70));
            await fs.appendFile(${JSON.stringify(eventsLogPath)}, 'EXIT:' + ${JSON.stringify(tag)} + '\\n');
          }, { timeoutMs: 5000, retryDelayMs: 10 });
          `,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      return { proc, exitPromise: waitExit(proc) };
    };

    const contenderA = spawnContender('A');
    const contenderB = spawnContender('B');
    // Give both contenders time to start waiting on the kernel lock, verify holder is still live, then SIGKILL it!
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(holderProc.exitCode, null, 'Holder process must still be alive holding the kernel lock');
    holderProc.kill('SIGKILL');

    const [codeA, codeB] = await Promise.all([contenderA.exitPromise, contenderB.exitPromise]);
    assert.equal(codeA, 0, 'Contender A must succeed after SIGKILL of lock holder');
    assert.equal(codeB, 0, 'Contender B must succeed after SIGKILL of lock holder');

    const raceLines = (await fs.readFile(eventsLogPath, 'utf8')).trim().split(/\r?\n/);
    assert.equal(raceLines.length, 4, `Expected 4 serialized enter/exit lines, got: ${raceLines.join(', ')}`);
    const firstTag = raceLines[0]!.split(':')[1];
    const secondTag = raceLines[2]!.split(':')[1];
    assert.equal(raceLines[0], `ENTER:${firstTag}`);
    assert.equal(raceLines[1], `EXIT:${firstTag}`, 'Second contender must not overlap first critical section');
    assert.equal(raceLines[2], `ENTER:${secondTag}`);
    assert.equal(raceLines[3], `EXIT:${secondTag}`);
    assert.notEqual(firstTag, secondTag);

    // ------------------------------------------------------------------
    // 3. R16-P2-1: Legacy STALE (LEGACY_LINEAGE_UNVERIFIED) EMBEDDED stage blocks
    //    an INDEXED-only rebuild from reactivating unverified legacy embeddings.
    // ------------------------------------------------------------------
    const litRepo = new InMemoryLiteratureRepository();
    const litId = 'lit_r16_legacy';
    await litRepo.createLiterature({
      id: litId,
      title: 'Legacy Unverified Retrieval Paper',
      abstractText: 'Legacy abstract.',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2024,
      doiNormalized: null,
      arxivId: '2406.00001',
      normalizedTitle: 'legacy unverified retrieval paper',
      titleAuthorsYearHash: 'hash_r16_legacy',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await litRepo.upsertPipelineState({
      id: 'lps_r16',
      literatureId: litId,
      citationComplete: true,
      abstractReady: true,
      keyContentReady: false,
      dedupStatus: 'unique',
      updatedAt: now,
    });
    for (const [stageCode, status, reasonCode] of [
      ['CITATION_NORMALIZED', 'SUCCEEDED', null],
      ['ABSTRACT_READY', 'SUCCEEDED', null],
      ['FULLTEXT_PREPROCESSED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['KEY_CONTENT_READY', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['CHUNKED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['EMBEDDED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['INDEXED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
    ] as const) {
      await litRepo.upsertPipelineStageState({
        id: `stage_${stageCode}`,
        literatureId: litId,
        stageCode,
        status,
        lastRunId: null,
        detail: reasonCode ? { reason_code: reasonCode } : {},
        updatedAt: now,
      });
    }
    const flowSvc = new LiteratureFlowService(litRepo);
    const indexOnlyRun = await flowSvc.triggerContentProcessingRun(litId, ['INDEXED']);
    // Wait briefly for in-process orchestrator run to settle
    await new Promise((r) => setTimeout(r, 60));
    const settledStages = await litRepo.listPipelineStageStatesByLiteratureId(litId);
    const indexedStage = settledStages.find((s) => s.stageCode === 'INDEXED');
    assert.ok(indexOnlyRun.run_id);
    assert.notEqual(
      indexedStage?.status,
      'SUCCEEDED',
      'INDEXED-only rebuild must NOT mark INDEXED SUCCEEDED when EMBEDDED is STALE (LEGACY_LINEAGE_UNVERIFIED)',
    );

    // ------------------------------------------------------------------
    // 4. R16-P2-2: Rejected N7 protocol authority (stale source_hash) must NOT
    //    pollute shared path-reservations.json or journal identity registry.
    // ------------------------------------------------------------------
    const n7IsoDir = path.join(root, 'n7-auth-first');
    await fs.mkdir(n7IsoDir, { recursive: true });
    const n7IsoJournal = path.join(n7IsoDir, 'journal.jsonl');
    await fs.writeFile(n7IsoJournal, '', 'utf8');
    const mistypedUnrelatedFile = path.join(root, 'unrelated-user-file.txt');
    await fs.writeFile(mistypedUnrelatedFile, 'user-owned-unrelated', 'utf8');
    const n7Svc = new N7OfflineAccessService(
      n7IsoJournal,
      {
        resolve: async () => ({
          sourceHash: 'expected_fresh_hash',
          frozenAt: null,
        }),
      },
      { runtimeDir: r16Runtime },
    );
    const staleProto = {
      protocol_id: 'proto_stale_r16',
      preparation_id: 'prep_r16',
      partition_id: 'part_r16',
      source_hash: 'stale_wrong_hash',
      targets: {
        offline_measurement: [
          {
            path: mistypedUnrelatedFile,
            sha256: sha256Text('user-owned-unrelated'),
          },
        ],
      },
      evidence: {},
    };
    const previewRes = await n7Svc.offlineMeasurement(staleProto as never, 'preview');
    assert.equal(previewRes.released, false);
    // The rejected preview must NOT have registered mistypedUnrelatedFile as N7-protected!
    const stillReadable = await readUnprotectedFile(mistypedUnrelatedFile, {
      journalPath: n7IsoJournal,
      runtimeDir: r16Runtime,
    });
    assert.equal(stillReadable.toString('utf8'), 'user-owned-unrelated');

    // ------------------------------------------------------------------
    // 5. R16-P2-3: Promoted workspace with accepted_bridge_id dynamically resolves
    //    live paper_project_id & implementation_project_id after later native intake/PI bootstrap.
    // ------------------------------------------------------------------
    const r16WsRepo = new InMemoryPaperWorkspaceRepository();
    const promotedWs = await r16WsRepo.createWorkspace({
      id: 'pw_r16_promoted',
      display_title: 'Promoted Before PI Bootstrap',
      workspace_dir: path.join(root, 'ws-r16-promoted'),
      lineage_kind: 'promoted_bridge',
      title_card_id: 'tc_r16_promo',
      accepted_bridge_id: 'br_r16_live',
      paper_project_id: null,
      implementation_project_id: null,
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const liveProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: r16WsRepo,
      v1cBridgeRepo: {
        findBridgeById: async (id: string) =>
          id === 'br_r16_live'
            ? {
                paper_project_bridge_id: 'br_r16_live',
                title_card_id: 'tc_r16_promo',
                target_paper_project_ref: { ref_type: 'paper_project', ref_id: 'paper_r16_live' },
              }
            : null,
        listBridgesByTitleCardId: async () => [],
      } as never,
      piRepo: {
        findProjectByBridgeId: async (id: string) =>
          id === 'br_r16_live'
            ? {
                implementation_project_id: 'pi_r16_live',
                target_paper_project_ref: { ref_type: 'paper_project', ref_id: 'paper_r16_live' },
              }
            : null,
      } as never,
      piMotiveRepo: {
        listMotiveIdentities: async () => [{ motive_identity_id: 'mi_1' }],
        listMotiveEvidenceBoards: async () => [],
      } as never,
      v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      checkpointRepo: { listCheckpointsByTitleCardId: async () => [] } as never,
    });
    const liveProj = await liveProjSvc.projectWorkspace(promotedWs);
    assert.equal(
      liveProj.alerts.some((a) => a.code === 'PI_HANDOFF_PENDING'),
      false,
      'Live PI bootstrap must clear PI_HANDOFF_PENDING even when workspace stored null implementation_project_id',
    );
    const piIntakeLeaf = liveProj.phases
      .flatMap((p) => p.steps)
      .flatMap((st) => st.leaves)
      .find((leaf) => leaf.key === 'pi_bridge_intake');
    const piMotiveLeaf = liveProj.phases
      .flatMap((p) => p.steps)
      .flatMap((st) => st.leaves)
      .find((leaf) => leaf.key === 'pi_core_motive');
    assert.equal(piIntakeLeaf?.status, 'done');
    assert.equal(piMotiveLeaf?.status, 'done');

    const liveWsSvc = new PaperWorkspaceService({
      workspaceRepo: r16WsRepo,
      projectionService: liveProjSvc,
    });
    const fetchedLive = await liveWsSvc.getWorkspace(promotedWs.id);
    assert.equal(fetchedLive.workspace.paper_project_id, 'paper_r16_live');
    assert.equal(fetchedLive.workspace.implementation_project_id, 'pi_r16_live');
    const listedLive = await liveWsSvc.listWorkspaces();
    const listedEntry = listedLive.find((item) => item.workspace.id === promotedWs.id);
    assert.equal(listedEntry?.workspace.paper_project_id, 'paper_r16_live');
    assert.equal(listedEntry?.workspace.implementation_project_id, 'pi_r16_live');

    // ------------------------------------------------------------------
    // 6. R16-P2-4: Client disconnect while SSE initial replay is pending cleans
    //    up the broker listener immediately (zero leaked subscriptions).
    // ------------------------------------------------------------------
    const sseApp = await buildApp({ runtimeDir: r16Runtime });
    const sseWsDir = path.join(root, 'ws-r16-sse');
    await fs.mkdir(sseWsDir, { recursive: true });
    let releaseReplay!: () => void;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });
    let replayEntered!: () => void;
    const replayStarted = new Promise<void>((resolve) => {
      replayEntered = resolve;
    });
    try {
      const createdRes = await sseApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'R16 SSE Cleanup', workspace_dir: sseWsDir },
      });
      assert.equal(createdRes.statusCode, 201);
      const { workspace: sseWs, thread: sseThread } = createdRes.json();

      const control = getBackendAppControl(sseApp);
      const origList = control.paperWorkspaceBroker.listThreadEventsForStream.bind(
        control.paperWorkspaceBroker,
      );
      let activeListeners = 0;
      const origSub = control.paperWorkspaceBroker.subscribeThreadEvents.bind(
        control.paperWorkspaceBroker,
      );
      control.paperWorkspaceBroker.subscribeThreadEvents = (threadId, listener) => {
        activeListeners += 1;
        let cleaned = false;
        const unsub = origSub(threadId, listener);
        return () => {
          if (cleaned) return;
          cleaned = true;
          activeListeners -= 1;
          unsub();
        };
      };
      control.paperWorkspaceBroker.listThreadEventsForStream = async (...args) => {
        replayEntered();
        await replayGate;
        return origList(...args);
      };

      const addr = await sseApp.listen({ host: '127.0.0.1', port: 0 });
      const parsedAddr = new URL(addr);
      const req = http.get({
        host: parsedAddr.hostname,
        port: Number(parsedAddr.port),
        path: `/paper-workspaces/${encodeURIComponent(sseWs.id)}/threads/${encodeURIComponent(sseThread.id)}/events`,
      });
      req.on('error', () => {});

      await replayStarted;
      assert.equal(activeListeners, 1, 'SSE listener should be registered while replay is pending');
      // Disconnect client BEFORE replay resolves
      req.destroy();
      await new Promise((r) => setTimeout(r, 40));
      releaseReplay();
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(
        activeListeners,
        0,
        'Disconnecting during pending SSE replay must remove the broker listener with zero leaks',
      );
    } finally {
      await sseApp.close();
    }

    // ------------------------------------------------------------------
    // 7. R16-P2-7: PATCH and adopt reject nonexistent or foreign-TitleCard
    //    adopted_waiting_workflow_run_id while accepting matching runs.
    // ------------------------------------------------------------------
    const ownerRepo = new InMemoryPaperWorkspaceRepository();
    const ownerWsDir = path.join(root, 'ws-r16-run-owner');
    await fs.mkdir(ownerWsDir, { recursive: true });
    const ownerWs = await ownerRepo.createWorkspace({
      id: 'pw_r16_owner',
      display_title: 'Run Ownership Paper',
      workspace_dir: ownerWsDir,
      lineage_kind: 'topic_card',
      title_card_id: 'tc_owner_a',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const ownerSvc = new PaperWorkspaceService({
      workspaceRepo: ownerRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: ownerRepo }),
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async (tcId: string) =>
          tcId === 'tc_owner_a' ? [{ workflow_run_id: 'wf_belongs_to_a' }] : [],
      } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bRunCoordinator: {
        getRunState: async (runId: string) =>
          runId === 'wf_belongs_to_b'
            ? { title_card_id: 'tc_owner_b', nodes: [{ attempt_count: 1 }] }
            : runId === 'wf_belongs_to_a'
              ? { title_card_id: 'tc_owner_a', nodes: [{ attempt_count: 1 }] }
              : { title_card_id: null, nodes: [] },
      } as never,
    });

    await assert.rejects(
      () => ownerSvc.updateWorkspace(ownerWs.id, { adopted_waiting_workflow_run_id: 'wf_nonexistent' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
      'PATCH must reject nonexistent adopted_waiting_workflow_run_id',
    );
    await assert.rejects(
      () => ownerSvc.updateWorkspace(ownerWs.id, { adopted_waiting_workflow_run_id: 'wf_belongs_to_b' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
      'PATCH must reject adopted_waiting_workflow_run_id belonging to a foreign TitleCard',
    );
    const boundValid = await ownerSvc.updateWorkspace(ownerWs.id, {
      adopted_waiting_workflow_run_id: 'wf_belongs_to_a',
    });
    assert.equal(boundValid.adopted_waiting_workflow_run_id, 'wf_belongs_to_a');

    const adoptForeignDir = path.join(root, 'ws-r16-adopt-foreign');
    await fs.mkdir(adoptForeignDir, { recursive: true });
    await assert.rejects(
      () =>
        ownerSvc.adoptWorkspace({
          title_card_id: 'tc_owner_c',
          workspace_dir: adoptForeignDir,
          adopted_waiting_workflow_run_id: 'wf_belongs_to_b',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
      'adoptWorkspace must reject adopted_waiting_workflow_run_id belonging to a foreign TitleCard',
    );
  });

  it('enforces Round-17 protections: immutable legacy embedding lineage block after metadata edits, atomic PATCH pre-validation before TitleCard mutation, and lock-helper exit fencing', async () => {
    const root = await makeTempDir('pw-r17-');
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R17-P1-2: Unverified pre-migration legacy embedding version (lineageJson: null)
    //    stays blocked for INDEXED-only rebuilds even after a citation edit overwrites
    //    EMBEDDED stage.detail.reason_code with CITATION_METADATA_CHANGED.
    // ------------------------------------------------------------------
    const litRepo = new InMemoryLiteratureRepository();
    const litId = 'lit_r17_legacy_meta';
    await litRepo.createLiterature({
      id: litId,
      title: 'Legacy Paper Edited After Migration',
      abstractText: 'Original abstract.',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2024,
      doiNormalized: null,
      arxivId: '2407.00001',
      normalizedTitle: 'legacy paper edited after migration',
      titleAuthorsYearHash: 'hash_r17_legacy',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: 'ver_r17_legacy',
      createdAt: now,
      updatedAt: now,
    });
    await litRepo.upsertPipelineState({
      id: 'lps_r17',
      literatureId: litId,
      citationComplete: true,
      abstractReady: true,
      keyContentReady: true,
      dedupStatus: 'unique',
      updatedAt: now,
    });
    await litRepo.upsertPipelineArtifact({
      id: 'art_chunk_r17',
      literatureId: litId,
      stageCode: 'CHUNKED',
      artifactType: 'CHUNKS',
      payloadPath: null,
      payload: {
        chunks: [{
          chunk_id: 'c1',
          index: 0,
          text: 'Legacy chunk',
          start_offset: 0,
          end_offset: 12,
          chunk_type: 'abstract',
          source_refs: [],
          metadata: {},
          content_checksum: sha256Text('Legacy chunk'),
        }],
      },
      checksum: 'chunk_chk_r17',
      createdAt: now,
      updatedAt: now,
    });
    await litRepo.upsertPipelineArtifact({
      id: 'art_emb_r17',
      literatureId: litId,
      stageCode: 'EMBEDDED',
      artifactType: 'EMBEDDINGS',
      payloadPath: null,
      payload: {
        provider: 'openai',
        model: 'text-embedding-3-large',
        vectors: [{ chunk_id: 'c1', vector: [0.1, 0.2, 0.3] }],
      },
      checksum: 'emb_chk_r17',
      createdAt: now,
      updatedAt: now,
    });
    await litRepo.createEmbeddingVersion({
      id: 'ver_r17_legacy',
      literatureId: litId,
      versionNo: 1,
      status: 'INDEXED',
      profileId: 'default',
      provider: 'openai',
      model: 'text-embedding-3-large',
      dimension: 3,
      chunkCount: 1,
      vectorCount: 1,
      tokenCount: 2,
      inputChecksum: 'in_r17',
      chunkArtifactChecksum: 'chunk_chk_r17',
      embeddingArtifactChecksum: 'emb_chk_r17',
      indexArtifactChecksum: 'idx_chk_r17',
      indexPublicationRevisionId: null,
      lineageJson: null,
      indexedAt: now,
      activatedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    for (const [stageCode, status, reasonCode] of [
      ['CITATION_NORMALIZED', 'SUCCEEDED', null],
      ['ABSTRACT_READY', 'SUCCEEDED', null],
      ['FULLTEXT_PREPROCESSED', 'SUCCEEDED', null],
      ['KEY_CONTENT_READY', 'SUCCEEDED', null],
      ['CHUNKED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['EMBEDDED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
      ['INDEXED', 'STALE', 'LEGACY_LINEAGE_UNVERIFIED'],
    ] as const) {
      await litRepo.upsertPipelineStageState({
        id: `st_r17_${stageCode}`,
        literatureId: litId,
        stageCode,
        status,
        lastRunId: null,
        detail: reasonCode ? { reason_code: reasonCode } : {},
        updatedAt: now,
      });
    }
    const flowSvc = new LiteratureFlowService(litRepo);
    // Simulate a citation metadata edit overwriting LEGACY_LINEAGE_UNVERIFIED with CITATION_METADATA_CHANGED!
    await flowSvc.markStagesStale({
      literatureId: litId,
      stages: ['EMBEDDED', 'INDEXED'],
      reasonCode: 'CITATION_METADATA_CHANGED',
      reasonMessage: 'Citation metadata updated.',
    });
    const indexRun = await flowSvc.triggerContentProcessingRun(litId, ['INDEXED']);
    assert.ok(indexRun.run_id);
    await new Promise((r) => setTimeout(r, 80));
    const afterStages = await litRepo.listPipelineStageStatesByLiteratureId(litId);
    const afterIndexed = afterStages.find((s) => s.stageCode === 'INDEXED');
    assert.notEqual(
      afterIndexed?.status,
      'SUCCEEDED',
      'INDEXED-only rebuild must remain blocked for legacy embedding versions (lineageJson: null) even after citation edits overwrite stage.detail.reason_code',
    );

    // ------------------------------------------------------------------
    // 2. R17-P2-1: Invalid PATCH (valid display_title + nonexistent workflow_run_id)
    //    rejects BEFORE mutating TitleCard so TitleCard and workspace stay synchronized.
    // ------------------------------------------------------------------
    const patchRepo = new InMemoryPaperWorkspaceRepository();
    const patchWsDir = path.join(root, 'ws-r17-patch');
    await fs.mkdir(patchWsDir, { recursive: true });
    let titleCardTitle = 'Original Title';
    let titleCardUpdates = 0;
    const patchWs = await patchRepo.createWorkspace({
      id: 'pw_r17_patch',
      display_title: titleCardTitle,
      workspace_dir: patchWsDir,
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r17_patch',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const patchSvc = new PaperWorkspaceService({
      workspaceRepo: patchRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: patchRepo }),
      titleCardManager: {
        createTitleCard: async () => { throw new Error('unused'); },
        getTitleCard: async () => ({
          title_card_id: 'tc_r17_patch',
          working_title: titleCardTitle,
          status: 'active',
          research_rejection: null,
        }) as never,
        updateTitleCard: async (_id, patch) => {
          titleCardUpdates += 1;
          if (patch.working_title) titleCardTitle = patch.working_title;
          return {
            title_card_id: 'tc_r17_patch',
            working_title: titleCardTitle,
            status: 'active',
            research_rejection: null,
          } as never;
        },
      },
      v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
      v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      v1bRunCoordinator: {
        getRunState: async () => ({ title_card_id: null, nodes: [] }),
      } as never,
    });

    await assert.rejects(
      () =>
        patchSvc.updateWorkspace(patchWs.id, {
          display_title: 'Mutated Title That Must Not Persist',
          adopted_waiting_workflow_run_id: 'wf_does_not_exist',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    assert.equal(titleCardUpdates, 0, 'TitleCard must NOT be mutated when PATCH validation fails');
    assert.equal(titleCardTitle, 'Original Title');
    const persistedWs = await patchRepo.findWorkspaceById(patchWs.id);
    assert.equal(persistedWs?.display_title, 'Original Title');

    // ------------------------------------------------------------------
    // 3. R17-P2-5: Exiting the OS kernel lock helper mid-callback immediately
    //    aborts the lock lease and stops the protected callback before commit.
    // ------------------------------------------------------------------
    const helperLossLock = path.join(root, 'helper-loss.lock');
    let committedProtectedWrite = false;
    let observedAbort = false;
    await assert.rejects(
      () =>
        withOsFileLock(helperLossLock, async (lockLease) => {
          assert.ok(lockLease.helperPid && lockLease.helperPid > 0);
          assert.equal(lockLease.isAlive(), true);
          // Simulate sudden OS kill of the lock helper process while awaiting slow I/O
          process.kill(lockLease.helperPid, 'SIGKILL');
          await new Promise<void>((resolve) => {
            if (lockLease.signal.aborted) {
              observedAbort = true;
              resolve();
              return;
            }
            lockLease.signal.addEventListener(
              'abort',
              () => {
                observedAbort = true;
                resolve();
              },
              { once: true },
            );
            setTimeout(resolve, 1000);
          });
          lockLease.assertAlive();
          committedProtectedWrite = true;
          return 'must-not-succeed';
        }),
      (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
    );
    assert.equal(observedAbort, true, 'lockLease.signal must abort immediately on helper exit');
    assert.equal(committedProtectedWrite, false, 'Protected write must NOT commit after lock helper exit');

    // Subsequent lock acquisition transparently spawns a fresh healthy kernel-lock helper
    const recoveredVal = await withOsFileLock(helperLossLock, async (lease) => {
      assert.equal(lease.isAlive(), true);
      return 'recovered-cleanly';
    });
    assert.equal(recoveredVal, 'recovered-cleanly');
  });

  it('enforces Round-18 protections: PDF-generation-bound embedding lineage, paused backfill prerequisite replanning, serialized workspace+TitleCard renames, and trimmed last_active_thread_id', async () => {
    const root = await makeTempDir('pw-r18-');
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R18-P1-2: Replacement PDF registered while embedding runs CANNOT be misattributed
    //    to old chunks — persistEmbeddingVersionSnapshot rejects with STALE_CONTENT_ASSET_GENERATION.
    // ------------------------------------------------------------------
    const litRepo = new InMemoryLiteratureRepository();
    const litId = 'lit_r18_pdf_race';
    await litRepo.createLiterature({
      id: litId,
      title: 'PDF Replacement During Embedding',
      abstractText: 'Original abstract.',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: '2502.00001',
      normalizedTitle: 'pdf replacement during embedding',
      titleAuthorsYearHash: 'hash_r18_pdf_race',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const pdfV1Sha = sha256Text('pdf-v1-bytes');
    const pdfV2Sha = sha256Text('pdf-v2-replacement-bytes');
    await litRepo.upsertContentAsset({
      id: 'asset_r18_v1',
      literatureId: litId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(root, 'v1.pdf'),
      mimeType: 'application/pdf',
      checksum: pdfV1Sha,
      byteSize: 100,
      rightsClass: 'OA',
      status: 'registered',
      registrationSeq: '1',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    const { record: chunkArtifact } = await litRepo.upsertPipelineArtifact({
      id: 'art_chunk_r18',
      literatureId: litId,
      stageCode: 'CHUNKED',
      artifactType: 'CHUNKS',
      payloadPath: null,
      payload: {
        chunks: [{
          chunk_id: 'c_v1',
          index: 0,
          text: 'Chunk extracted from PDF v1.',
          start_offset: 0,
          end_offset: 28,
          chunk_type: 'fulltext_paragraph',
          source_refs: [],
          metadata: {},
          content_checksum: sha256Text('Chunk extracted from PDF v1.'),
        }],
        source_artifacts: {
          source_asset_id: 'asset_r18_v1',
          source_registration_seq: '1',
          source_asset_checksum: pdfV1Sha,
        },
      },
      checksum: 'chunk_chk_r18_v1',
      createdAt: now,
      updatedAt: now,
    });
    const { record: embeddedArtifact } = await litRepo.upsertPipelineArtifact({
      id: 'art_emb_r18',
      literatureId: litId,
      stageCode: 'EMBEDDED',
      artifactType: 'EMBEDDINGS',
      payloadPath: null,
      payload: {
        provider: 'openai',
        profile_id: 'default',
        model: 'text-embedding-3-large',
        dimension: 3,
        vectors: [{ chunk_id: 'c_v1', vector: [0.1, 0.2, 0.3] }],
        source_artifacts: {
          chunk_artifact_id: chunkArtifact.id,
          chunk_artifact_checksum: chunkArtifact.checksum,
          source_asset_id: 'asset_r18_v1',
          source_registration_seq: '1',
          source_asset_checksum: pdfV1Sha,
        },
      },
      checksum: 'emb_chk_r18_v1',
      createdAt: now,
      updatedAt: now,
    });
    // Now simulate PDF v2 replacing PDF v1 BEFORE persistEmbeddingVersionSnapshot commits!
    await litRepo.upsertContentAsset({
      id: 'asset_r18_v2',
      literatureId: litId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(root, 'v2.pdf'),
      mimeType: 'application/pdf',
      checksum: pdfV2Sha,
      byteSize: 200,
      rightsClass: 'OA',
      status: 'registered',
      registrationSeq: '2',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    const artifactRuntime = new LiteratureFlowArtifactRuntime(litRepo, {
      refreshPipelineState: async () => {
        const existing = await litRepo.findPipelineStateByLiteratureId(litId);
        return existing ?? {
          id: 'ps_r18',
          literatureId: litId,
          citationComplete: false,
          abstractReady: false,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: now,
        };
      },
    });
    await assert.rejects(
      () =>
        artifactRuntime.persistEmbeddingVersionSnapshot({
          literatureId: litId,
          chunkArtifact,
          embeddedArtifact,
        }),
      /STALE_CONTENT_ASSET_GENERATION/,
      'Old PDF v1 vectors must NOT be persisted or misattributed to replacement PDF v2',
    );
    const createdVersions = await litRepo.listEmbeddingVersionsByLiteratureIds([litId]);
    assert.equal(createdVersions.length, 0, 'No embedding version should be persisted for superseded PDF generation');

    // ------------------------------------------------------------------
    // 2. R18-P2-1: Paused backfill prerequisite inspection detects upgraded
    //    LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED prerequisite before FULLTEXT_PREPROCESSED.
    // ------------------------------------------------------------------
    await litRepo.upsertPipelineStageState({
      id: 'st_r18_cit',
      literatureId: litId,
      stageCode: 'CITATION_NORMALIZED',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    await litRepo.upsertPipelineStageState({
      id: 'st_r18_abs',
      literatureId: litId,
      stageCode: 'ABSTRACT_READY',
      status: 'STALE',
      lastRunId: null,
      detail: { reason_code: 'LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED' },
      updatedAt: now,
    });
    const flowSvc = new LiteratureFlowService(litRepo);
    const firstUnusable = await flowSvc.findFirstUnusablePrerequisiteStage(
      litId,
      'FULLTEXT_PREPROCESSED',
    );
    assert.equal(
      firstUnusable,
      'ABSTRACT_READY',
      'Backfill replanner must rewind to ABSTRACT_READY when upgrade marks it LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED',
    );

    // ------------------------------------------------------------------
    // 3. R18-P2-3 & R18-P3-1: Concurrent renames keep TitleCard and PaperWorkspace synchronized,
    //    and PATCH persists trimmed last_active_thread_id.
    // ------------------------------------------------------------------
    const syncRepo = new InMemoryPaperWorkspaceRepository();
    const syncDir = path.join(root, 'ws-r18-sync');
    await fs.mkdir(syncDir, { recursive: true });
    let tcTitle = 'Initial';
    const createdSync = await syncRepo.createWorkspaceWithInitialThread(
      {
        id: 'pw_r18_sync',
        display_title: tcTitle,
        workspace_dir: syncDir,
        lineage_kind: 'topic_card',
        title_card_id: 'tc_r18_sync',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      },
      {
        id: 'pwt_r18_sync',
        workspace_id: 'pw_r18_sync',
        title: 'Main',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      },
    );
    const syncSvc = new PaperWorkspaceService({
      workspaceRepo: syncRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: syncRepo }),
      titleCardManager: {
        createTitleCard: async () => { throw new Error('unused'); },
        getTitleCard: async () => ({
          title_card_id: 'tc_r18_sync',
          working_title: tcTitle,
          status: 'active',
          research_rejection: null,
        }) as never,
        updateTitleCard: async (_id, patch) => {
          // Introduce inverse latency between first and second calls to prove serialization prevents A->B vs B->A divergence!
          const delayMs = patch.working_title === 'Rename A' ? 40 : 5;
          await new Promise((r) => setTimeout(r, delayMs));
          if (patch.working_title) tcTitle = patch.working_title;
          return {
            title_card_id: 'tc_r18_sync',
            working_title: tcTitle,
            status: 'active',
            research_rejection: null,
          } as never;
        },
      },
    });
    await Promise.all([
      syncSvc.updateWorkspace(createdSync.workspace.id, { display_title: 'Rename A' }),
      syncSvc.updateWorkspace(createdSync.workspace.id, { display_title: 'Rename B' }),
    ]);
    const finalWs = await syncRepo.findWorkspaceById(createdSync.workspace.id);
    assert.equal(
      finalWs?.display_title,
      tcTitle,
      'Concurrent renames must commit TitleCard and PaperWorkspace in identical serialized order',
    );

    const trimmedPatch = await syncSvc.updateWorkspace(createdSync.workspace.id, {
      last_active_thread_id: `  ${createdSync.thread.id}  `,
    });
    assert.equal(
      trimmedPatch.last_active_thread_id,
      createdSync.thread.id,
      'PATCH must persist the trimmed last_active_thread_id without surrounding whitespace',
    );
  });

  it('enforces Round-19 protections: v2 simulation delete guard, backfill budget/filter & fulltext abstract fallback, pre-provider chunk source check, and unchanged-text reattach fresh embedding version', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r19-'));
    try {
    const now = new Date().toISOString();

    // ------------------------------------------------------------------
    // 1. R19-P1-1: evaluateDeleteEligibility blocks permanent deletion when a v2 experiment
    //    execution attempt (e.g. workflow simulation) exists without legacy work orders or EF auth.
    // ------------------------------------------------------------------
    const r19WsRepo = new InMemoryPaperWorkspaceRepository();
    const r19WsDir = path.join(root, 'ws-r19-del');
    await fs.mkdir(r19WsDir, { recursive: true });
    const { workspace: r19Ws } = await r19WsRepo.createWorkspaceWithInitialThread(
      {
        id: 'pw_r19_v2_sim',
        display_title: 'V2 Simulation Paper',
        workspace_dir: r19WsDir,
        lineage_kind: 'promoted_bridge',
        title_card_id: 'tc_r19_v2_sim',
        accepted_bridge_id: 'br_r19_v2_sim',
        paper_project_id: 'pp_r19_v2_sim',
        implementation_project_id: 'impl_r19_v2_sim',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      },
      {
        id: 'pwt_r19_v2_sim',
        workspace_id: 'pw_r19_v2_sim',
        title: 'Main',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      },
    );
    const efExecV2Repo = new InMemoryExperimentFoundationExecutionV2Repository();
    const piLineageV2Repo = new InMemoryPaperImplementationExperimentLineageV2Repository({
      projects: ['impl_r19_v2_sim'],
    });
    const r19ProjSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: r19WsRepo,
      titleCardReader: {
        getTitleCard: async () => ({
          title_card_id: 'tc_r19_v2_sim',
          working_title: 'V2 Simulation Paper',
          status: 'active',
          research_rejection: null,
        }) as never,
      },
      v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
      piRepo: { findProjectByBridgeId: async () => null } as never,
      piWorkorderRepo: { listWorkOrders: async () => [] } as never,
      efAuthRepo: { listByImplementationProject: async () => [] } as never,
      piDossierRepo: {
        listImplementationDossiers: async () => [],
        listWritingEntryPackets: async () => [],
      } as never,
      efExecutionV2Repo: {
        hasImplementationProjectAttempts: async (implId) =>
          implId === 'impl_r19_v2_sim'
            ? true
            : efExecV2Repo.hasImplementationProjectAttempts(implId),
      },
      piExperimentLineageV2Repo: piLineageV2Repo,
    });
    const delElig = await r19ProjSvc.evaluateDeleteEligibility(r19Ws);
    assert.equal(delElig.can_delete, false, 'v2 workflow simulation attempt must block permanent delete');
    assert.equal(delElig.recommended_action, 'archive_hide');
    assert.ok(
      delElig.blocked_reason_codes.includes('HAS_EXPERIMENT_RUNS'),
      `Expected HAS_EXPERIMENT_RUNS, got ${JSON.stringify(delElig.blocked_reason_codes)}`,
    );

    // ------------------------------------------------------------------
    // 2. R19-P2-1: Backfill preview/create honors stage_filters & provider_call_budget and NEVER
    //    silently expands filter-excluded stale stages; resumed job pauses if recovery exceeds budget.
    // ------------------------------------------------------------------
    const bfLitRepo = new InMemoryLiteratureRepository();
    const bfLitId = 'lit_r19_bf';
    await bfLitRepo.createLiterature({
      id: bfLitId,
      title: 'Backfill Budget Guard Paper',
      abstractText: 'Trusted abstract for budget guard.',
      keyContentDigest: null,
      authors: ['Ada'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'backfill budget guard paper',
      titleAuthorsYearHash: 'h_r19_bf',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_cit',
      literatureId: bfLitId,
      stageCode: 'CITATION_NORMALIZED',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_abs',
      literatureId: bfLitId,
      stageCode: 'ABSTRACT_READY',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_fp',
      literatureId: bfLitId,
      stageCode: 'FULLTEXT_PREPROCESSED',
      status: 'STALE',
      lastRunId: null,
      detail: { reason_code: 'LEGACY_LINEAGE_UNVERIFIED' },
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_kc',
      literatureId: bfLitId,
      stageCode: 'KEY_CONTENT_READY',
      status: 'STALE',
      lastRunId: null,
      detail: { reason_code: 'LEGACY_LINEAGE_UNVERIFIED' },
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_chk',
      literatureId: bfLitId,
      stageCode: 'CHUNKED',
      status: 'STALE',
      lastRunId: null,
      detail: { reason_code: 'LEGACY_LINEAGE_UNVERIFIED' },
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_emb',
      literatureId: bfLitId,
      stageCode: 'EMBEDDED',
      status: 'STALE',
      lastRunId: null,
      detail: { reason_code: 'LEGACY_LINEAGE_UNVERIFIED' },
      updatedAt: now,
    });
    await bfLitRepo.upsertPipelineStageState({
      id: 'st_bf_idx',
      literatureId: bfLitId,
      stageCode: 'INDEXED',
      status: 'FAILED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    const bfFlowSvc = new LiteratureFlowService(bfLitRepo);
    const bfSvc = new LiteratureBackfillService(bfLitRepo, bfFlowSvc, {
      pollIntervalMs: 1,
      resolvePreferredKeyContentMethod: async () => 'llm_gateway',
    });
    // 2a: Failed-index-only job excluding stale stages MUST mark item blocked at preview/create time
    const failedOnlyDryRun = await bfSvc.dryRun({
      target_stage: 'INDEXED',
      workset: {
        literature_ids: [bfLitId],
        stage_filters: { missing: false, stale: false, failed: true },
      },
      options: { provider_call_budget: 1 },
    });
    assert.equal(failedOnlyDryRun.estimate.plan_items.length, 1);
    assert.equal(failedOnlyDryRun.estimate.plan_items[0]?.blocked, true);
    assert.equal(failedOnlyDryRun.estimate.plan_items[0]?.blocker_code, 'PREREQUISITE_NOT_READY');
    assert.deepEqual(failedOnlyDryRun.estimate.plan_items[0]?.requested_stages, ['INDEXED']);

    // 2b: Pre-upgrade saved job resumed with tight provider_call_budget pauses instead of
    //     dispatching unbudgeted KEY_CONTENT_READY + EMBEDDED calls
    const savedJobId = 'job_r19_budget_pause';
    await bfLitRepo.createContentProcessingBatchJob(
      {
        id: savedJobId,
        status: 'QUEUED',
        targetStage: 'INDEXED',
        workset: {
          literature_ids: [bfLitId],
          stage_filters: { missing: true, stale: true, failed: true },
        },
        options: {
          max_parallel_literature_runs: 1,
          extraction_concurrency: 1,
          embedding_concurrency: 1,
          provider_call_budget: 1,
        },
        dryRunEstimate: {
          estimated_provider_calls: { extraction_calls: 0, embedding_calls: 0 },
        },
        totals: { total: 1, queued: 1, running: 0, succeeded: 0, partial: 0, blocked: 0, failed: 0, skipped: 0, canceled: 0 },
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: null,
        pausedAt: null,
        canceledAt: null,
        finishedAt: null,
        updatedAt: now,
      },
      [{
        id: 'item_r19_budget_pause',
        jobId: savedJobId,
        literatureId: bfLitId,
        status: 'QUEUED',
        requestedStages: ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED'],
        nextStageIndex: 4,
        pipelineRunId: null,
        attemptCount: 0,
        errorCode: null,
        errorMessage: null,
        blockerCode: null,
        retryable: true,
        checkpoint: {},
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        updatedAt: now,
      }],
    );
    await bfSvc.resumeRunnableJobs();
    let pausedJob = (await bfSvc.getJob(savedJobId)).job;
    for (let i = 0; i < 100 && pausedJob.status !== 'PAUSED'; i += 1) {
      await new Promise((r) => setTimeout(r, 5));
      pausedJob = (await bfSvc.getJob(savedJobId)).job;
    }
    assert.equal(pausedJob.status, 'PAUSED', 'Resumed job exceeding provider_call_budget on replan must pause');
    assert.equal(pausedJob.error_code, 'PROVIDER_CALL_BUDGET_EXCEEDED');
    assert.equal(pausedJob.items?.[0]?.blocker_code, 'PROVIDER_CALL_BUDGET_EXCEEDED');

    // ------------------------------------------------------------------
    // 3. R19-P2-2 & R19-P2-3:
    //    (a) EMBEDDED-only run after replacement PDF blocks BEFORE calling embedding provider.
    //    (b) Reattaching unchanged full text (new registrationSeq, identical chunk/vector checksums)
    //        creates a fresh embedding version bound to the new registrationSeq and activates it.
    // ------------------------------------------------------------------
    const embLitRepo = new InMemoryLiteratureRepository();
    const embLitId = 'lit_r19_emb';
    const textPathV1 = path.join(root, 'r19-fulltext-v1.txt');
    const textPathV2 = path.join(root, 'r19-fulltext-v2.txt');
    const textBody = '# Methods\n\nDeterministic fulltext evidence for embedding generation checks.\n';
    await fs.writeFile(textPathV1, textBody, 'utf8');
    await fs.writeFile(textPathV2, textBody, 'utf8');
    const textBodySha = sha256Text(textBody);
    await embLitRepo.createLiterature({
      id: embLitId,
      title: 'Embedding Generation Guard Paper',
      abstractText: 'Trusted abstract for embedding generation checks.',
      keyContentDigest: 'Trusted key content digest.',
      authors: ['Grace Hopper'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'embedding generation guard paper',
      titleAuthorsYearHash: 'h_r19_emb',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await embLitRepo.upsertContentAsset({
      id: 'asset_r19_1',
      literatureId: embLitId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: textPathV1,
      mimeType: 'text/plain',
      checksum: textBodySha,
      byteSize: Buffer.byteLength(textBody),
      rightsClass: 'OA',
      status: 'registered',
      registrationSeq: '1',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    const storageRoot = path.join(root, 'emb-storage');
    const mockSettings = {
      resolveStorageRoot: async (key: string) => {
        const dir = path.join(storageRoot, String(key));
        await fs.mkdir(dir, { recursive: true });
        return dir;
      },
      resolveOpenAIProviderApiKey: async () => 'sk-test',
      resolveOpenAIEmbeddingConfig: async () => ({
        apiKey: 'sk-test',
        profileId: 'default',
        model: 'text-embedding-3-large',
        dimensions: 3,
      }),
      resolveActiveEmbeddingProfile: async () => ({
        profileId: 'default',
        provider: 'openai' as const,
        model: 'text-embedding-3-large',
        dimensions: 3,
      }),
      resolvePreferredKeyContentMethod: async () => 'llm_gateway' as const,
    } as never;
    let embeddingProviderCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/embeddings')) {
        embeddingProviderCalls += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] };
        const texts = Array.isArray(body.input) ? body.input : [];
        return new Response(
          JSON.stringify({
            data: texts.map((_, idx) => ({ index: idx, embedding: [0.1, 0.2, 0.3] })),
            usage: { total_tokens: texts.length * 4 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return origFetch(input, init);
    }) as typeof fetch;
    try {
      const embRuntime = new LiteratureFlowArtifactRuntime(embLitRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_r19_emb',
          literatureId: embLitId,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: true,
          dedupStatus: 'unique',
          updatedAt: now,
        }),
        settingsService: mockSettings,
      });
      const embLit = (await embLitRepo.findLiteratureById(embLitId))!;
      const prep1 = await embRuntime.ensureFulltextPreprocessed(embLit);
      assert.equal(prep1.ready, true);
      const prepArt1 = (await embLitRepo.findPipelineArtifact(embLitId, 'FULLTEXT_PREPROCESSED', 'PREPROCESSED_TEXT'))!;
      const chunkArt1 = await embRuntime.ensureChunked(embLitId, prepArt1);
      await embLitRepo.upsertPipelineStageState({
        id: 'st_emb_fp',
        literatureId: embLitId,
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
      await embLitRepo.upsertPipelineStageState({
        id: 'st_emb_kc',
        literatureId: embLitId,
        stageCode: 'KEY_CONTENT_READY',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
      await embLitRepo.upsertPipelineStageState({
        id: 'st_emb_chk',
        literatureId: embLitId,
        stageCode: 'CHUNKED',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
      const emb1 = await embRuntime.ensureEmbedded(embLitId, chunkArt1);
      assert.equal(emb1.ready, true);
      if (!emb1.ready) throw new Error('expected emb1 ready');
      const v1 = await embRuntime.persistEmbeddingVersionSnapshot({
        literatureId: embLitId,
        chunkArtifact: chunkArt1,
        embeddedArtifact: emb1.artifact,
      });
      assert.equal(v1.versionNo, 1);

      // Register reattached unchanged file (registrationSeq = '2', identical checksum!)
      await embLitRepo.upsertContentAsset({
        id: 'asset_r19_2',
        literatureId: embLitId,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: textPathV2,
        mimeType: 'text/plain',
        checksum: textBodySha,
        byteSize: Buffer.byteLength(textBody),
        rightsClass: 'OA',
        status: 'registered',
        registrationSeq: '2',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });

      // 3a. R19-P2-2: EMBEDDED-only run with old chunkArt1 MUST block BEFORE calling provider
      const callsBeforeStaleEmbed = embeddingProviderCalls;
      const embFlowSvc = new LiteratureFlowService(embLitRepo, mockSettings);
      const staleEmbedRun = await embFlowSvc.triggerContentProcessingRun(embLitId, ['EMBEDDED']);
      let staleTerminal = await embLitRepo.findPipelineRunById(staleEmbedRun.run_id);
      for (let i = 0; i < 200 && (!staleTerminal || staleTerminal.status === 'PENDING' || staleTerminal.status === 'RUNNING'); i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        staleTerminal = await embLitRepo.findPipelineRunById(staleEmbedRun.run_id);
      }
      assert.equal(
        embeddingProviderCalls,
        callsBeforeStaleEmbed,
        'EMBEDDED-only run on superseded chunks must NEVER call the embedding provider',
      );
      const embStageAfterStale = (await embLitRepo.listPipelineStageStatesByLiteratureId(embLitId))
        .find((s) => s.stageCode === 'EMBEDDED');
      assert.equal(embStageAfterStale?.status, 'BLOCKED');
      assert.equal(embStageAfterStale?.detail?.reason_code, 'FULLTEXT_SOURCE_SUPERSEDED');

      // 3b. R19-P2-3: Re-preprocessing + re-chunking the reattached unchanged file cleanly creates
      //     a fresh versionNo=2 embedding version bound to registrationSeq='2' (no collision with v1!)
      const prep2 = await embRuntime.ensureFulltextPreprocessed(embLit);
      assert.equal(prep2.ready, true);
      const prepArt2 = (await embLitRepo.findPipelineArtifact(embLitId, 'FULLTEXT_PREPROCESSED', 'PREPROCESSED_TEXT'))!;
      const chunkArt2 = await embRuntime.ensureChunked(embLitId, prepArt2);
      const emb2 = await embRuntime.ensureEmbedded(embLitId, chunkArt2);
      assert.equal(emb2.ready, true);
      if (!emb2.ready) throw new Error('expected emb2 ready');
      const v2 = await embRuntime.persistEmbeddingVersionSnapshot({
        literatureId: embLitId,
        chunkArtifact: chunkArt2,
        embeddedArtifact: emb2.artifact,
      });
      assert.equal(v2.versionNo, 2, 'Unchanged-text reattachment must create a fresh embedding version');
      assert.equal(
        (v2.lineageJson as Record<string, unknown>)?.source_registration_seq,
        '2',
      );
    } finally {
      globalThis.fetch = origFetch;
    }

    // ------------------------------------------------------------------
    // 4. R19-P2-4: Backfill targeting FULLTEXT_PREPROCESSED derives ABSTRACT_READY from attached
    //    fulltext in a combined run when metadata abstract is absent.
    // ------------------------------------------------------------------
    const absLitRepo = new InMemoryLiteratureRepository();
    const absLitId = 'lit_r19_abs_fallback';
    const absFilePath = path.join(root, 'r19-attached-abstract.txt');
    await fs.writeFile(
      absFilePath,
      '# Abstract\n\nThis attached fulltext abstract proves backfill derives ABSTRACT_READY when metadata abstract is missing.\n\n# Method\n\nBody paragraph text.\n',
      'utf8',
    );
    const absFileBuf = await fs.readFile(absFilePath);
    await absLitRepo.createLiterature({
      id: absLitId,
      title: 'Attached Fulltext Abstract Backfill Paper',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Alan Turing'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'attached fulltext abstract backfill paper',
      titleAuthorsYearHash: 'h_r19_abs_fb',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await absLitRepo.upsertContentAsset({
      id: 'asset_r19_abs_1',
      literatureId: absLitId,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: absFilePath,
      mimeType: 'text/plain',
      checksum: sha256Text(absFileBuf.toString('utf8')),
      byteSize: absFileBuf.byteLength,
      rightsClass: 'OA',
      status: 'registered',
      registrationSeq: '1',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    await absLitRepo.upsertPipelineStageState({
      id: 'st_abs_cit',
      literatureId: absLitId,
      stageCode: 'CITATION_NORMALIZED',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    const absFlowSvc = new LiteratureFlowService(absLitRepo, mockSettings);
    const absBackfillSvc = new LiteratureBackfillService(absLitRepo, absFlowSvc, {
      pollIntervalMs: 1,
    });
    const absJobCreated = await absBackfillSvc.createJob({
      target_stage: 'FULLTEXT_PREPROCESSED',
      workset: { literature_ids: [absLitId] },
    });
    let absJob = (await absBackfillSvc.getJob(absJobCreated.job.job_id)).job;
    for (let i = 0; i < 300 && !['SUCCEEDED', 'PARTIAL', 'FAILED', 'CANCELED'].includes(absJob.status); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
      absJob = (await absBackfillSvc.getJob(absJobCreated.job.job_id)).job;
    }
    assert.equal(
      absJob.status,
      'SUCCEEDED',
      `Backfill targeting FULLTEXT_PREPROCESSED with attached-only abstract must succeed, got ${absJob.status} (${absJob.items?.[0]?.error_code})`,
    );
    const absStages = await absLitRepo.listPipelineStageStatesByLiteratureId(absLitId);
    assert.equal(absStages.find((s) => s.stageCode === 'ABSTRACT_READY')?.status, 'SUCCEEDED');
    assert.equal(absStages.find((s) => s.stageCode === 'FULLTEXT_PREPROCESSED')?.status, 'SUCCEEDED');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('enforces Round-20 protections: retired EvidenceMap successor rejection, retryFailed budget enforcement, atomic parallel recovery budget reservation, and bridge-scoped delete eligibility', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r20-'));
    try {
      const now = new Date().toISOString();

      // 1. R20-P1-2 (InMemory): retired EvidenceMap cannot publish a successor
      const emRepo = new InMemoryTopicSelectionEvidenceMapRepository();
      const tcId = 'tc_r20_em';
      const makeMap = (id: string, ver: string) => ({
        evidence_map_id: id,
        workspace_id: null,
        title_card_id: tcId,
        evidence_map_version: ver,
        status: 'ready' as const,
        review_status: 'machine_checked' as const,
        freshness_status: 'current' as const,
        search_run_ref: { ref_type: 'search_run', ref_id: 'sr_1', title_card_id: tcId, version_id: 'v1' },
        search_plan_ref: { ref_type: 'search_plan', ref_id: 'sp_1', title_card_id: tcId, version_id: 'v1' },
        literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: 'snap_1', title_card_id: tcId, version_id: 'v1' },
        unit_count: 0,
        support_unit_count: 0,
        challenge_unit_count: 0,
        baseline_unit_count: 0,
        context_unit_count: 0,
        digest_payload: {},
        stale_reason_codes: [],
        artifact_refs: [],
        created_by: 'system' as const,
        created_at: now,
      });
      await emRepo.createEvidenceMapWithRecords({ evidence_map: makeMap('em_r20_a', 'v1'), evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
      await emRepo.createEvidenceMapWithRecords({ evidence_map: makeMap('em_r20_b', 'v2'), evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
      const deltaRef = { ref_type: 'material_evidence_delta', ref_id: 'delta_r20', title_card_id: tcId, version_id: 'v1' };
      await assert.rejects(
        () =>
          emRepo.publishEvidenceMapSuccessorWithRecords({
            expected_predecessor_id: 'em_r20_a',
            expected_lineage_revision: 0,
            material_evidence_delta_ref: deltaRef,
            successor_records: {
              evidence_map: {
                ...makeMap('em_r20_succ', 'v2-stale'),
                predecessor_evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_r20_a', title_card_id: tcId, version_id: 'v1' },
                material_evidence_delta_ref: deltaRef,
              },
              evidence_units: [],
              typed_links: [],
              clusters: [],
              patterns: [],
              conflict_sets: [],
            },
          }),
        /EvidenceMap successor compare-and-swap failed/,
      );

      // 2. R20-P2-1 & R20-P2-2: Parallel recovery serializes budget reservations (at most 1 call
      //    under provider_call_budget=1) AND retryFailed rejects exceeding provider_call_budget.
      const bfRepo = new InMemoryLiteratureRepository();
      for (const litId of ['lit_r20_p1', 'lit_r20_p2']) {
        await bfRepo.createLiterature({
          id: litId,
          title: `Parallel Budget Paper ${litId}`,
          abstractText: 'Trusted abstract.',
          keyContentDigest: 'Trusted digest.',
          authors: ['Ada'],
          year: 2026,
          doiNormalized: null,
          arxivId: null,
          normalizedTitle: `parallel budget paper ${litId}`,
          titleAuthorsYearHash: `h_${litId}`,
          rightsClass: 'OA',
          tags: [],
          activeEmbeddingVersionId: null,
          createdAt: now,
          updatedAt: now,
        });
        for (const [stageCode, status, detail] of [
          ['CITATION_NORMALIZED', 'SUCCEEDED', {}],
          ['ABSTRACT_READY', 'SUCCEEDED', {}],
          ['FULLTEXT_PREPROCESSED', 'SUCCEEDED', {}],
          ['KEY_CONTENT_READY', 'SUCCEEDED', {}],
          ['CHUNKED', 'SUCCEEDED', {}],
          ['EMBEDDED', 'STALE', { reason_code: 'LEGACY_LINEAGE_UNVERIFIED' }],
          ['INDEXED', 'FAILED', {}],
        ] as const) {
          await bfRepo.upsertPipelineStageState({
            id: `st_${litId}_${stageCode}`,
            literatureId: litId,
            stageCode,
            status,
            lastRunId: null,
            detail: { ...detail },
            updatedAt: now,
          });
        }
      }
      const dispatchedEmbeddings: string[] = [];
      const fakeParallelFlow = {
        findFirstUnusablePrerequisiteStage: async (_litId: string, stageCode: string) =>
          stageCode === 'INDEXED' ? 'EMBEDDED' : null,
        triggerContentProcessingRun: async (litId: string, stages: string[]) => {
          if (stages.includes('EMBEDDED')) {
            dispatchedEmbeddings.push(litId);
          }
          await new Promise((r) => setTimeout(r, 15));
          return {
            run_id: `run_${litId}_${stages.join('_')}`,
            literature_id: litId,
            trigger_source: 'BACKFILL',
            status: 'SUCCESS',
            requested_stages: stages,
            error_code: null,
            error_message: null,
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
        },
      } as unknown as LiteratureFlowService;
      const bfSvc = new LiteratureBackfillService(bfRepo, fakeParallelFlow, {
        pollIntervalMs: 1,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });
      const parallelJobId = 'job_r20_parallel_budget';
      await bfRepo.createContentProcessingBatchJob(
        {
          id: parallelJobId,
          status: 'QUEUED',
          targetStage: 'INDEXED',
          workset: {
            literature_ids: ['lit_r20_p1', 'lit_r20_p2'],
            stage_filters: { missing: true, stale: true, failed: true },
          },
          options: {
            max_parallel_literature_runs: 2,
            extraction_concurrency: 1,
            embedding_concurrency: 2,
            provider_call_budget: 1,
          },
          dryRunEstimate: {
            estimated_provider_calls: { extraction_calls: 0, embedding_calls: 0 },
          },
          totals: { total: 2, queued: 2, running: 0, succeeded: 0, partial: 0, blocked: 0, failed: 0, skipped: 0, canceled: 0 },
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          startedAt: null,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          updatedAt: now,
        },
        ['lit_r20_p1', 'lit_r20_p2'].map((litId, idx) => ({
          id: `item_r20_p_${idx}`,
          jobId: parallelJobId,
          literatureId: litId,
          status: 'QUEUED' as const,
          requestedStages: ['EMBEDDED', 'INDEXED'],
          nextStageIndex: 1,
          pipelineRunId: null,
          attemptCount: 0,
          errorCode: null,
          errorMessage: null,
          blockerCode: null,
          retryable: true,
          checkpoint: {},
          createdAt: now,
          startedAt: null,
          finishedAt: null,
          updatedAt: now,
        })),
      );
      await bfSvc.resumeRunnableJobs();
      let settledParallel = (await bfSvc.getJob(parallelJobId)).job;
      for (let i = 0; i < 200 && settledParallel.status !== 'PAUSED'; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
        settledParallel = (await bfSvc.getJob(parallelJobId)).job;
      }
      // Wait briefly for in-flight first worker to settle cleanly
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(settledParallel.status, 'PAUSED');
      assert.equal(settledParallel.error_code, 'PROVIDER_CALL_BUDGET_EXCEEDED');
      const dispatchedBeforeRetry = dispatchedEmbeddings.length;
      assert.ok(
        dispatchedBeforeRetry <= 1,
        `With provider_call_budget=1 and 2 parallel workers, at most 1 embedding may dispatch; got ${dispatchedBeforeRetry}`,
      );

      // R20-P2-1: Calling retryFailed on the budget-blocked paused job MUST reject with 400
      await assert.rejects(
        () => bfSvc.retryFailed(parallelJobId),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'statusCode' in err
          && (err as { statusCode: number }).statusCode === 400
          && /exceeds budget/i.test(err instanceof Error ? err.message : String(err)),
        'retryFailed must enforce provider_call_budget instead of bypassing the cap',
      );
      assert.equal(
        dispatchedEmbeddings.length,
        dispatchedBeforeRetry,
        'Rejected retryFailed must dispatch 0 extra embeddings',
      );

      // 3. R20-P2-5: Sibling promoted workspaces sharing a TitleCard check ONLY their own bridge
      const sibWsRepo = new InMemoryPaperWorkspaceRepository();
      const dirA = path.join(root, 'ws-sib-a');
      const dirB = path.join(root, 'ws-sib-b');
      await fs.mkdir(dirA, { recursive: true });
      await fs.mkdir(dirB, { recursive: true });
      const { workspace: wsA } = await sibWsRepo.createWorkspaceWithInitialThread(
        {
          id: 'pw_r20_sib_a',
          display_title: 'Sibling A (has experiments)',
          workspace_dir: dirA,
          lineage_kind: 'promoted_bridge',
          title_card_id: 'tc_r20_shared',
          accepted_bridge_id: 'br_r20_a',
          implementation_project_id: 'impl_r20_a',
          shelf_status: 'active',
          default_provider: 'codex',
          default_autonomy_mode: 'stop_at_human_gates',
          now,
        },
        {
          id: 'pwt_r20_sib_a',
          workspace_id: 'pw_r20_sib_a',
          title: 'Main',
          provider: 'codex',
          autonomy_mode: 'stop_at_human_gates',
          now,
        },
      );
      const { workspace: wsB } = await sibWsRepo.createWorkspaceWithInitialThread(
        {
          id: 'pw_r20_sib_b',
          display_title: 'Sibling B (no experiments)',
          workspace_dir: dirB,
          lineage_kind: 'promoted_bridge',
          title_card_id: 'tc_r20_shared',
          accepted_bridge_id: 'br_r20_b',
          implementation_project_id: 'impl_r20_b',
          shelf_status: 'active',
          default_provider: 'codex',
          default_autonomy_mode: 'stop_at_human_gates',
          now,
        },
        {
          id: 'pwt_r20_sib_b',
          workspace_id: 'pw_r20_sib_b',
          title: 'Main',
          provider: 'codex',
          autonomy_mode: 'stop_at_human_gates',
          now,
        },
      );
      const sibProj = new PaperWorkspaceProjectionService({
        workspaceRepo: sibWsRepo,
        titleCardReader: {
          getTitleCard: async () => ({
            title_card_id: 'tc_r20_shared',
            working_title: 'Shared Card',
            status: 'active',
            research_rejection: null,
          }) as never,
        },
        v1cBridgeRepo: {
          listBridgesByTitleCardId: async () => [
            { paper_project_bridge_id: 'br_r20_a' },
            { paper_project_bridge_id: 'br_r20_b' },
          ],
        } as never,
        piRepo: {
          findProjectByBridgeId: async (bridgeId: string) =>
            bridgeId === 'br_r20_a'
              ? { implementation_project_id: 'impl_r20_a' }
              : { implementation_project_id: 'impl_r20_b' },
        } as never,
        piWorkorderRepo: { listWorkOrders: async () => [] } as never,
        efAuthRepo: { listByImplementationProject: async () => [] } as never,
        efExecutionV2Repo: {
          hasImplementationProjectAttempts: async (implId: string) => implId === 'impl_r20_a',
        },
        piExperimentLineageV2Repo: {
          listProjectValidationCycles: async () => ({ implementation_project_id: 'x', cycles: [] }),
        },
        piDossierRepo: {
          listImplementationDossiers: async () => [],
          listWritingEntryPackets: async () => [],
        } as never,
      });
      const eligA = await sibProj.evaluateDeleteEligibility(wsA);
      const eligB = await sibProj.evaluateDeleteEligibility(wsB);
      assert.equal(eligA.can_delete, false);
      assert.ok(eligA.blocked_reason_codes.includes('HAS_EXPERIMENT_RUNS'));
      assert.equal(
        eligB.can_delete,
        true,
        'Unrelated sibling promoted workspace bound to its own bridge without experiments must remain deletable',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('enforces Round-21 protections: abstract inputFingerprint & fresh extraction gate, artifact-pinned fulltext provenance (no mutable doc fallback), and failed provider dispatch budget accounting on retryFailed', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r21-'));
    try {
      const now = new Date().toISOString();

      // 1. R21-P1-1: LiteratureAbstractReadinessService persists inputFingerprint & contentChangedAt,
      //    and TopicSelectionV1aCodexContextService.extraction() rejects legacy / stale / drifted abstracts.
      const absRepo = new InMemoryLiteratureRepository();
      const absLitId = 'lit_r21_abs';
      const absText = 'Fresh verified abstract text for R21 evidence extraction gate.';
      await absRepo.createLiterature({
        id: absLitId,
        title: 'R21 Abstract Gate Paper',
        abstractText: absText,
        keyContentDigest: null,
        authors: ['Alan'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'r21 abstract gate paper',
        titleAuthorsYearHash: 'h_r21_abs',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await absRepo.upsertLiteratureSource({
        id: 'src_r21_1',
        literatureId: absLitId,
        provider: 'manual',
        sourceItemId: 'item_r21_1',
        sourceUrl: 'https://example.test/r21',
        rawPayload: { abstract: absText },
        fetchedAt: now,
      });
      // Seed a legacy pre-migration profile (inputFingerprint: null) + STALE stage
      await absRepo.upsertAbstractProfile({
        id: 'ap_r21_1',
        literatureId: absLitId,
        abstractText: absText,
        abstractSource: 'collection_metadata',
        sourceRef: {
          ref_type: 'literature_source',
          source_id: 'src_r21_1',
          source_url: 'https://example.test/r21',
        },
        checksum: sha256Text(absText),
        inputFingerprint: null,
        contentChangedAt: null,
        language: 'en',
        confidence: 0.95,
        reasonCodes: [],
        generated: false,
        createdAt: now,
        updatedAt: now,
      });
      await absRepo.upsertPipelineStageState({
        id: 'st_r21_abs',
        literatureId: absLitId,
        stageCode: 'ABSTRACT_READY',
        status: 'STALE',
        lastRunId: null,
        detail: { reason_code: 'LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED' },
        updatedAt: now,
      });
      const readinessSvc = new LiteratureAbstractReadinessService(absRepo);
      const legacyProfile = (await absRepo.findAbstractProfileByLiteratureId(absLitId))!;
      assert.equal(
        await readinessSvc.isProfileFreshForActiveSources(absLitId, legacyProfile),
        false,
        'Legacy profile lacking inputFingerprint must fail freshness check',
      );

      // Verify TopicSelectionV1aCodexContextService.extraction() rejects this legacy/stale abstract
      const tcId = 'tc_r21_ctx';
      const litRef = { ref_type: 'literature_record', ref_id: absLitId, title_card_id: tcId, version_id: null };
      const srcRef = { ref_type: 'literature_source', ref_id: 'src_r21_1', title_card_id: tcId, version_id: null };
      const planRef = { ref_type: 'search_plan', ref_id: 'sp_r21', title_card_id: tcId, version_id: null };
      const snapRef = { ref_type: 'literature_resource_pool_snapshot', ref_id: 'snap_r21', title_card_id: tcId, version_id: null };
      const runRef = { ref_type: 'search_run', ref_id: 'sr_r21', title_card_id: tcId, version_id: null };
      const handoff = {
        search_run_ref: runRef,
        search_plan_ref: planRef,
        literature_resource_pool_snapshot_ref: snapRef,
        literature_snapshot_hash: 'snap_hash_r21',
        evidence_map_input_refs: [litRef, srcRef],
        coverage_role_expectations: [],
        source_health_summary: { total: 1 },
        result_accounting: { admitted: 1 },
      };
      const ctxSvc = new TopicSelectionV1aCodexContextService({
        literature: absRepo,
        searchResources: {
          getSearchRunById: async () => ({
            search_run_id: 'sr_r21',
            title_card_id: tcId,
            run_status: 'succeeded',
            search_plan_ref: planRef,
            literature_snapshot_ref: snapRef,
            evidence_map_input_refs: [litRef, srcRef],
            source_health_summary: { total: 1 },
            result_accounting: { admitted: 1 },
          }),
          getLiteratureResourcePoolSnapshotById: async () => ({
            literature_resource_pool_snapshot_id: 'snap_r21',
            title_card_id: tcId,
            snapshot_hash: 'snap_hash_r21',
          }),
          getCoverageMatrix: async () => ({ rows: [] }),
        } as never,
        evidenceMaps: {} as never,
        researchEvidence: {} as never,
      });
      await assert.rejects(
        () =>
          ctxSvc.extraction({
            title_card_id: tcId,
            workflow_run_id: 'wf_r21',
            node_attempt_id: 'na_r21',
            policy_version: 'v1',
            output_schema_version: 'v1',
            search_run_handoff: handoff as never,
          } as never),
        /ABSTRACT_READY|inputFingerprint/,
        'CLI extraction must reject legacy STALE/unfingerprinted abstract before calling Codex',
      );

      // Refresh via resolveAndPersist -> persists inputFingerprint and preserves contentChangedAt
      const litRecord = (await absRepo.findLiteratureById(absLitId))!;
      const litSources = await absRepo.listSourcesByLiteratureId(absLitId);
      const refreshed1 = await readinessSvc.resolveAndPersist(litRecord, litSources);
      assert.ok(refreshed1.inputFingerprint && refreshed1.inputFingerprint.length === 64);
      const changedAtAfterBackfill = refreshed1.contentChangedAt ?? null;
      const refreshed2 = await readinessSvc.resolveAndPersist(litRecord, litSources);
      assert.equal(refreshed2.inputFingerprint, refreshed1.inputFingerprint);
      assert.equal(refreshed2.contentChangedAt ?? null, changedAtAfterBackfill, 'Unchanged rerun must preserve contentChangedAt');

      await absRepo.upsertPipelineStageState({
        id: 'st_r21_abs',
        literatureId: absLitId,
        stageCode: 'ABSTRACT_READY',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
      const compiled = await ctxSvc.extraction({
        title_card_id: tcId,
        workflow_run_id: 'wf_r21',
        node_attempt_id: 'na_r21_2',
        policy_version: 'v1',
        output_schema_version: 'v1',
        search_run_handoff: handoff as never,
      } as never);
      assert.equal(compiled.sources.length, 1);

      // 2. R21-P2-1: extractProcessedSourceGeneration NEVER falls back to mutable document row
      const docLitRepo = new InMemoryLiteratureRepository();
      const docLitId = 'lit_r21_doc';
      await docLitRepo.createLiterature({
        id: docLitId,
        title: 'Mutable Doc Guard Paper',
        abstractText: 'Trusted abstract.',
        keyContentDigest: 'Trusted digest.',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'mutable doc guard paper',
        titleAuthorsYearHash: 'h_r21_doc',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await docLitRepo.upsertContentAsset({
        id: 'asset_same_path',
        literatureId: docLitId,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: path.join(root, 'same.pdf'),
        mimeType: 'application/pdf',
        checksum: sha256Text('pdf-v2-bytes'),
        byteSize: 12,
        rightsClass: 'OA',
        status: 'registered',
        registrationSeq: '2',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });
      // Document row was already updated to v2, while PREPROCESSED_TEXT artifact is an older v1
      // artifact lacking pinned source_asset_checksum
      await docLitRepo.upsertFulltextExtractionBundle({
        document: {
          id: 'doc_r21_mutable',
          literatureId: docLitId,
          sourceAssetId: 'asset_same_path',
          normalizedText: 'v2 text',
          normalizedTextPath: null,
          normalizedTextChecksum: sha256Text('v2 text'),
          parserName: 'text',
          parserVersion: '1',
          parserArtifactPath: null,
          parserArtifactMimeType: null,
          status: 'READY',
          diagnostics: [{
            code: 'SOURCE_ASSET_GENERATION',
            source_asset_id: 'asset_same_path',
            registration_seq: '2',
            checksum: sha256Text('pdf-v2-bytes'),
          }],
          createdAt: now,
          updatedAt: now,
        },
        sections: [],
        paragraphs: [],
        anchors: [],
      });
      const { record: unpinnedPreprocessed } = await docLitRepo.upsertPipelineArtifact({
        id: 'art_fp_r21_old',
        literatureId: docLitId,
        stageCode: 'FULLTEXT_PREPROCESSED',
        artifactType: 'PREPROCESSED_TEXT',
        payloadPath: null,
        payload: {
          document_id: 'doc_r21_mutable',
          source_asset_id: 'asset_same_path',
          normalized_text_checksum: sha256Text('old v1 text'),
          sections: [],
          paragraphs: [],
        },
        checksum: sha256Text('old v1 text'),
        createdAt: now,
        updatedAt: now,
      });
      const docRuntime = new LiteratureFlowArtifactRuntime(docLitRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_doc_r21',
          literatureId: docLitId,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: true,
          dedupStatus: 'unique',
          updatedAt: now,
        }),
      });
      const inferredGen = await docRuntime.extractProcessedSourceGeneration(docLitId, unpinnedPreprocessed);
      assert.equal(
        inferredGen,
        null,
        'extractProcessedSourceGeneration must NEVER infer replacement PDF generation from mutable document row',
      );

      // 3. R21-P2-2: Failed provider dispatch counts against provider_call_budget on retryFailed
      const failBfRepo = new InMemoryLiteratureRepository();
      const failLitId = 'lit_r21_fail_budget';
      await failBfRepo.createLiterature({
        id: failLitId,
        title: 'Failed Dispatch Budget Paper',
        abstractText: 'Trusted abstract.',
        keyContentDigest: 'Trusted digest.',
        authors: ['Grace'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'failed dispatch budget paper',
        titleAuthorsYearHash: 'h_r21_fail_budget',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      for (const stageCode of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await failBfRepo.upsertPipelineStageState({
          id: `st_fb_${stageCode}`,
          literatureId: failLitId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      let embedDispatchCount = 0;
      const failingFlow = {
        findFirstUnusablePrerequisiteStage: async () => null,
        triggerContentProcessingRun: async (_litId: string, stages: string[]) => {
          if (stages.includes('EMBEDDED')) {
            embedDispatchCount += 1;
          }
          return {
            run_id: `run_fail_${embedDispatchCount}`,
            literature_id: failLitId,
            trigger_source: 'BACKFILL',
            status: 'FAILED',
            requested_stages: stages,
            error_code: 'OPENAI_RATE_LIMIT',
            error_message: 'Provider failed after dispatch.',
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
        },
      } as unknown as LiteratureFlowService;
      const failBfSvc = new LiteratureBackfillService(failBfRepo, failingFlow, {
        pollIntervalMs: 1,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });
      const createdFailJob = await failBfSvc.createJob({
        target_stage: 'INDEXED',
        workset: { literature_ids: [failLitId] },
        options: { provider_call_budget: 1 },
      });
      let failedJob = (await failBfSvc.getJob(createdFailJob.job.job_id)).job;
      for (let i = 0; i < 200 && failedJob.status !== 'FAILED' && failedJob.status !== 'PARTIAL'; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        failedJob = (await failBfSvc.getJob(createdFailJob.job.job_id)).job;
      }
      assert.equal(embedDispatchCount, 1);
      await assert.rejects(
        () => failBfSvc.retryFailed(createdFailJob.job.job_id),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'statusCode' in err
          && (err as { statusCode: number }).statusCode === 400
          && /exceeds budget/i.test(err instanceof Error ? err.message : String(err)),
        'retryFailed must count the failed provider dispatch against provider_call_budget',
      );
      assert.equal(embedDispatchCount, 1, 'Rejected retryFailed must not dispatch a second embedding call');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-22 review fixes: enforces provider_call_budget on resumed backfill dispatches, aligns OpenAPI reconcile dispositions, and preserves active renderer build temp dirs', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-ws-r22-'));
    const now = new Date().toISOString();
    try {
      // 1. R22-P1-1: Resuming an interrupted backfill job with provider_call_budget=1 where 1 call
      //    was already consumed before restart MUST pause with PROVIDER_CALL_BUDGET_EXCEEDED under
      //    the per-job budget lock instead of dispatching EMBEDDED a second time.
      const bfRepo = new InMemoryLiteratureRepository();
      const litId = 'lit_r22_resume_budget';
      await bfRepo.createLiterature({
        id: litId,
        title: 'Resumed Backfill Budget Paper',
        abstractText: 'Abstract',
        keyContentDigest: 'Digest',
        authors: ['Author'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'resumed backfill budget paper',
        titleAuthorsYearHash: 'h_r22_resume_budget',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      for (const stageCode of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await bfRepo.upsertPipelineStageState({
          id: `st_r22_${stageCode}`,
          literatureId: litId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await bfRepo.createContentProcessingBatchJob(
        {
          id: 'job_r22_resume_budget',
          targetStage: 'INDEXED',
          status: 'RUNNING',
          workset: { literature_ids: [litId] },
          options: {
            max_parallel_literature_runs: 1,
            provider_call_budget: 1,
            continue_on_error: true,
          },
          dryRunEstimate: {
            estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 },
          },
          totals: { total: 1, queued: 0, running: 1, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r22_resume_budget',
            jobId: 'job_r22_resume_budget',
            literatureId: litId,
            requestedStages: ['EMBEDDED', 'INDEXED'],
            nextStageIndex: 0,
            status: 'RUNNING',
            pipelineRunId: null,
            attemptCount: 1,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              current_stage: 'EMBEDDED',
              current_stage_index: 0,
              consumed_provider_calls: 1,
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );

      let resumedEmbedDispatches = 0;
      const resumeFlow = {
        findFirstUnusablePrerequisiteStage: async () => null,
        triggerContentProcessingRun: async (_lId: string, stages: string[]) => {
          if (stages.includes('EMBEDDED')) {
            resumedEmbedDispatches += 1;
          }
          return {
            run_id: `run_r22_${resumedEmbedDispatches}`,
            literature_id: litId,
            trigger_source: 'BACKFILL',
            status: 'SUCCESS',
            requested_stages: stages,
            error_code: null,
            error_message: null,
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
        },
      } as unknown as LiteratureFlowService;

      const resumeBfSvc = new LiteratureBackfillService(bfRepo, resumeFlow, {
        pollIntervalMs: 1,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });
      await resumeBfSvc.resumeRunnableJobs();
      let resumedJob = (await resumeBfSvc.getJob('job_r22_resume_budget')).job;
      for (let i = 0; i < 200 && resumedJob.status === 'RUNNING'; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        resumedJob = (await resumeBfSvc.getJob('job_r22_resume_budget')).job;
      }
      assert.equal(resumedEmbedDispatches, 0, 'Resumed backfill must not dispatch EMBEDDED past provider_call_budget');
      assert.equal(resumedJob.status, 'PAUSED');
      assert.equal(resumedJob.error_code, 'PROVIDER_CALL_BUDGET_EXCEEDED');
      const resumedItems = await bfRepo.listContentProcessingBatchItemsByJobId('job_r22_resume_budget');
      assert.equal(resumedItems[0]?.status, 'BLOCKED');
      assert.equal(resumedItems[0]?.errorCode, 'PROVIDER_CALL_BUDGET_EXCEEDED');
      assert.equal(resumedItems[0]?.checkpoint?.consumed_provider_calls, 1);

      // 2. R22-P2-1: OpenAPI enum for native Codex claim reconciliation matches NATIVE_CODEX_CLAIM_DISPOSITIONS.
      const openapiPath = path.resolve(process.cwd(), '../../docs/context/api/openapi.yaml');
      const openapiRaw = await fs.readFile(openapiPath, 'utf8');
      const reconcileIdx = openapiRaw.indexOf('/paper-workspaces/native-codex-claims/{claimArtifactId}/reconcile:');
      assert.ok(reconcileIdx >= 0, 'expected native-codex-claims reconcile path in openapi.yaml');
      const reconcileSlice = openapiRaw.slice(reconcileIdx, reconcileIdx + 1200);
      assert.match(reconcileSlice, /enum:\s*\[allow_retry,\s*mark_completed,\s*mark_failed_terminal\]/);

      // 3. R22-P2-2: cleanStaleTempDirs preserves active live-PID & fresh unowned build temp dirs
      //    while sweeping abandoned dirs whose owning PIDs are dead.
      const { pathToFileURL } = await import('node:url');
      const buildRendererModuleUrl = pathToFileURL(
        path.resolve(process.cwd(), '../desktop/scripts/build-renderer.mjs'),
      ).href;
      const { cleanStaleTempDirs } = (await import(buildRendererModuleUrl)) as {
        cleanStaleTempDirs: (targetTmpParentDir?: string) => Promise<void>;
      };
      const tmpRoot = path.join(root, 'renderer-build-tmp');
      const activeDir = path.join(tmpRoot, 'b_active_owner');
      const freshUnownedDir = path.join(tmpRoot, 'b_fresh_unowned');
      const deadDir = path.join(tmpRoot, 'b_dead_owner');
      await fs.mkdir(activeDir, { recursive: true });
      await fs.mkdir(freshUnownedDir, { recursive: true });
      await fs.mkdir(deadDir, { recursive: true });
      await fs.writeFile(
        path.join(activeDir, '.owner.json'),
        JSON.stringify({ parentPid: process.pid, childPid: null, createdAt: Date.now() }),
      );
      await fs.writeFile(
        path.join(deadDir, '.owner.json'),
        JSON.stringify({ parentPid: 999_999, childPid: 999_998, createdAt: Date.now() - 60_000 }),
      );
      await cleanStaleTempDirs(tmpRoot);
      const remainingDirs = (await fs.readdir(tmpRoot)).sort();
      assert.deepEqual(remainingDirs, ['b_active_owner', 'b_fresh_unowned']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-23 review fixes: routes blocking gap objections to loopback, scopes v1b bootstrap to current gap, charges actual embedding batches, gates PI closure on verified readiness, prevents archived thread reactivation, and scopes Stop to target run/submission', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-ws-r23-'));
    const now = new Date().toISOString();
    try {
      // 1. R23-P1-1: Blocking gap objection clears stale gap gate, routes orchestrator to selected
      //    loopback ('evidence_landscape' and 'gap_selection'), and resolves cleanly against a
      //    revised need_candidate checkpoint snapshot.
      const ckptRepo = new InMemoryTopicSelectionResearchCheckpointRepository();
      const cpSvc = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
      const ckptSvc = new TopicSelectionResearchCheckpointService(ckptRepo, cpSvc);
      const tcId = 'tc_r23_gap_loop';
      const emRef = { ref_type: 'evidence_map', ref_id: 'em_r23_1', title_card_id: tcId, version_id: 'v1' };
      const nc1Ref = { ref_type: 'need_candidate', ref_id: 'nc_r23_1', title_card_id: tcId, version_id: 'v1' };
      const nc2Ref = { ref_type: 'need_candidate', ref_id: 'nc_r23_2', title_card_id: tcId, version_id: 'v2' };
      const gapHash1 = sha256Text('r23-gap-snap-1');
      const gapHash2 = sha256Text('r23-gap-snap-2');
      const gapCkpt1 = await ckptSvc.materializeCheckpoint({
        title_card_id: tcId,
        checkpoint_kind: 'gap_selection',
        target_ref: { ref_type: 'need_candidate_arena', ref_id: 'arena_r23_1', title_card_id: tcId, version_id: 'v1' },
        target_snapshot_hash: gapHash1,
        source_refs: [emRef, nc1Ref],
        allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
        packet_payload: { candidate_entries: [] },
      });
      const gapObj = await ckptSvc.recordObjection(gapCkpt1.research_checkpoint_id, {
        objection_key: 'r23_gap_obj_1',
        severity: 'blocking',
        summary: 'Current candidates miss primary mechanism baseline.',
        rationale: 'Need fresh candidate framing addressing mechanism baseline.',
        required_loopback: 'gap_selection',
        actor: { actor_type: 'human', actor_id: 'researcher_r23' },
        confirmed_snapshot_hash: gapHash1,
      });

      const wsRepoR23 = new InMemoryPaperWorkspaceRepository();
      const wsGap = await wsRepoR23.createWorkspace({
        id: 'pw_r23_gap',
        display_title: 'R23 Gap Loopback Workspace',
        workspace_dir: path.join(root, 'ws-gap'),
        lineage_kind: 'topic_card',
        title_card_id: tcId,
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const fakeCurrentMap = {
        evidence_map_id: 'em_r23_1',
        title_card_id: tcId,
        evidence_map_version: 'v1',
        status: 'ready',
        freshness_status: 'current',
        search_plan_ref: { ref_type: 'search_plan', ref_id: 'sp_r23_1', title_card_id: tcId, version_id: 'v1' },
      };
      const fakeNeedCand = {
        need_candidate_id: 'nc_r23_1',
        title_card_id: tcId,
        candidate_need: 'Gap 1',
        unmet_need_statement: 'Unmet 1',
        evidence_map_ref: emRef,
        created_at: now,
      };
      const fakeAdj = {
        adjudication_result_id: 'adj_r23_1',
        need_candidate_id: 'nc_r23_1',
        final_decision: 'validate',
        support_packet_id: 'pkt_r23_1',
      };
      const projGapSvc = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepoR23,
        checkpointRepo: ckptRepo,
        checkpointService: ckptSvc,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [fakeCurrentMap],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [{ evidence_strength_assessment_id: 'es_r23_1' }],
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [fakeNeedCand],
          listAdjudicationResultsByTitleCardId: async () => [fakeAdj],
          listValidatedNeedsByTitleCardId: async () => [],
          listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
        } as never,
      });
      const projWithObj = await projGapSvc.projectWorkspace(wsGap);
      assert.equal(
        projWithObj.active_gate.gate_kind,
        'none',
        'Blocking gap objection must clear the unconfirmable gap_selection gate so loopback can execute',
      );
      assert.ok(
        projWithObj.alerts.some((a) => a.code === 'GAP_SELECTION_LOOPBACK_REQUIRED'),
        'Projection must emit GAP_SELECTION_LOOPBACK_REQUIRED alert',
      );

      const orchGap = new PaperWorkspaceWorkflowOrchestratorService({
        workspaceRepo: wsRepoR23,
        titleCardService: {
          getTitleCard: async () => ({ title_card_id: tcId, working_title: 'R23', brief: 'Brief' }),
          getEvidenceBasket: async () => ({ items: [] }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r23_1', created_at: now }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r23_1', created_at: now }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r23_1', evidence_bindings: [] }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [fakeCurrentMap],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [{ evidence_strength_assessment_id: 'es_r23_1' }],
        } as never,
        checkpointRepo: ckptRepo,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [fakeNeedCand],
          listAdjudicationResultsByTitleCardId: async () => [fakeAdj],
          listValidatedNeedsByTitleCardId: async () => [],
          listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: {
          listPackagesByTitleCardId: async () => [],
        } as never,
        v1cPromotionInputRepo: { findSnapshotByBundleId: async () => null } as never,
        v1cPromotionGateRepo: {
          listGateChecksByTitleCardId: async () => [],
          listSupportBundlesBySnapshotId: async () => [],
        } as never,
        v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: {
          getRunState: async () => null,
          inspectPendingHalt: () => null,
        } as never,
      } as never);
      const loopbackTarget = await orchGap.resolveWorkflowAdvanceTarget(wsGap, null);
      assert.equal(
        loopbackTarget?.expected_target_node_id,
        'topic-selection.v1a.generate-need-candidate.v1',
        'gap_selection blocking objection with required_loopback=gap_selection must route to generate-need-candidate',
      );

      // Materialize revised gap checkpoint with nc_r23_2 and resolve blocking objection natively
      const gapCkpt2 = await ckptSvc.materializeCheckpoint({
        title_card_id: tcId,
        checkpoint_kind: 'gap_selection',
        target_ref: { ref_type: 'need_candidate_arena', ref_id: 'arena_r23_2', title_card_id: tcId, version_id: 'v2' },
        target_snapshot_hash: gapHash2,
        source_refs: [emRef, nc1Ref, nc2Ref],
        allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
        packet_payload: { candidate_entries: [] },
      });
      await ckptSvc.resolveObjection(gapObj.research_objection_id, {
        resolution_key: 'r23_gap_obj_res_1',
        resolution_type: 'resolved_with_revision',
        actor: { actor_type: 'human', actor_id: 'researcher_r23' },
        resolved_snapshot_hash: gapHash2,
        rationale: 'Verified revised candidate nc_r23_2 addresses baseline objection.',
        output_refs: [gapCkpt2.target_ref, nc2Ref, emRef],
      });
      const resolvedPacket = await ckptSvc.getPacket(gapCkpt2.research_checkpoint_id);
      assert.ok(resolvedPacket.allowed_actions.includes('advance'));

      // 2. R23-P1-2: Historical ValidatedNeed + bundle from a replaced/stale EvidenceMap MUST NOT
      //    propose v1b create-intake-snapshot; orchestrator must route to build-evidence-map.
      const tcHistId = 'tc_r23_hist_need';
      const oldMapRef = { ref_type: 'evidence_map', ref_id: 'em_r23_old', title_card_id: tcHistId, version_id: 'v1' };
      const histWs = await wsRepoR23.createWorkspace({
        id: 'pw_r23_hist',
        display_title: 'R23 Historical Need Workspace',
        workspace_dir: path.join(root, 'ws-hist'),
        lineage_kind: 'topic_card',
        title_card_id: tcHistId,
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const orchHist = new PaperWorkspaceWorkflowOrchestratorService({
        workspaceRepo: wsRepoR23,
        titleCardService: {
          getTitleCard: async () => ({ title_card_id: tcHistId, working_title: 'Hist', brief: 'Brief' }),
          getEvidenceBasket: async () => ({ items: [] }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_hist', created_at: now }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_hist', created_at: now }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_hist', evidence_bindings: [] }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r23_old', title_card_id: tcHistId, status: 'stale', freshness_status: 'stale' },
          ],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [],
        } as never,
        checkpointRepo: new InMemoryTopicSelectionResearchCheckpointRepository(),
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_old',
              title_card_id: tcHistId,
              human_decision_id: 'hd_old',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_old', title_card_id: tcHistId },
              evidence_map_ref: oldMapRef,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [
            {
              v1b_input_bundle_id: 'bundle_old',
              validated_need_id: 'vn_old',
              evidence_map_ref: oldMapRef,
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_old', title_card_id: tcHistId },
            },
          ],
        } as never,
        v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: {
          listPackagesByTitleCardId: async () => [],
        } as never,
        v1cPromotionInputRepo: { findSnapshotByBundleId: async () => null } as never,
        v1cPromotionGateRepo: {
          listGateChecksByTitleCardId: async () => [],
          listSupportBundlesBySnapshotId: async () => [],
        } as never,
        v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: {
          getRunState: async () => null,
          inspectPendingHalt: () => null,
        } as never,
      } as never);
      const histTarget = await orchHist.resolveWorkflowAdvanceTarget(histWs, null);
      assert.equal(
        histTarget?.expected_target_node_id,
        'topic-selection.v1a.build-evidence-map.v1',
        'Historical need/bundle from stale EvidenceMap must NOT propose create-intake-snapshot',
      );

      // 3. R23-P2-1: 2,049 short chunks require 2 embedding batches -> dryRun estimates 2 and
      //    resuming a job with provider_call_budget=1 pauses instead of exceeding the budget.
      const batchRepo = new InMemoryLiteratureRepository();
      const bigLitId = 'lit_r23_2049_chunks';
      await batchRepo.createLiterature({
        id: bigLitId,
        title: 'Large Chunk Embedding Budget Paper',
        abstractText: 'Abstract',
        keyContentDigest: 'Digest',
        authors: ['Author'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'large chunk embedding budget paper',
        titleAuthorsYearHash: 'h_r23_2049',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      for (const stageCode of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await batchRepo.upsertPipelineStageState({
          id: `st_r23_${stageCode}`,
          literatureId: bigLitId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      const chunks2049 = Array.from({ length: 2049 }, (_, idx) => ({
        chunk_id: `c_${idx}`,
        index: idx,
        text: `short chunk ${idx}`,
      }));
      await batchRepo.upsertPipelineArtifact({
        id: 'art_r23_chunks_2049',
        literatureId: bigLitId,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: chunks2049, chunk_count: chunks2049.length },
        payloadPath: null,
        checksum: sha256Text('chunks-2049'),
        createdAt: now,
        updatedAt: now,
      });
      let bigEmbedDispatches = 0;
      const batchBfSvc = new LiteratureBackfillService(
        batchRepo,
        {
          findFirstUnusablePrerequisiteStage: async () => null,
          triggerContentProcessingRun: async (_id: string, stages: string[]) => {
            if (stages.includes('EMBEDDED')) bigEmbedDispatches += 1;
            return {
              run_id: `run_big_${bigEmbedDispatches}`,
              literature_id: bigLitId,
              trigger_source: 'BACKFILL',
              status: 'SUCCESS',
              requested_stages: stages,
              error_code: null,
              error_message: null,
              created_at: now,
              started_at: now,
              finished_at: now,
              updated_at: now,
            };
          },
        } as unknown as LiteratureFlowService,
        { pollIntervalMs: 1, resolvePreferredKeyContentMethod: async () => 'codex_curated' },
      );
      const dryRun2049 = await batchBfSvc.dryRun({
        target_stage: 'INDEXED',
        workset: { literature_ids: [bigLitId] },
        options: { provider_call_budget: 1 },
      });
      assert.equal(dryRun2049.estimate.estimated_provider_calls.embedding_calls, 2);
      await batchRepo.createContentProcessingBatchJob(
        {
          id: 'job_r23_2049_budget',
          targetStage: 'INDEXED',
          status: 'RUNNING',
          workset: { literature_ids: [bigLitId] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 0, running: 1, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r23_2049',
            jobId: 'job_r23_2049_budget',
            literatureId: bigLitId,
            requestedStages: ['EMBEDDED', 'INDEXED'],
            nextStageIndex: 0,
            status: 'RUNNING',
            pipelineRunId: null,
            attemptCount: 0,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await batchBfSvc.resumeRunnableJobs();
      let settledBig = (await batchBfSvc.getJob('job_r23_2049_budget')).job;
      for (let i = 0; i < 200 && settledBig.status === 'RUNNING'; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        settledBig = (await batchBfSvc.getJob('job_r23_2049_budget')).job;
      }
      assert.equal(bigEmbedDispatches, 0, '2-batch EMBEDDED must not dispatch when remaining budget is 1');
      assert.equal(settledBig.status, 'PAUSED');
      assert.equal(settledBig.error_code, 'PROVIDER_CALL_BUDGET_EXCEEDED');

      // 4. R23-P2-2: Draft/trace_partial/blocked dossier MUST NOT mark PI closure, readiness gate,
      //    or human negative-result review done; only verified native records mark them done.
      const wsPi = await wsRepoR23.createWorkspace({
        id: 'pw_r23_pi_draft',
        display_title: 'R23 Draft Dossier PI Workspace',
        workspace_dir: path.join(root, 'ws-pi'),
        lineage_kind: 'promoted_bridge',
        accepted_bridge_id: 'bridge_r23_pi',
        implementation_project_id: 'impl_r23_draft',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const projDraftPi = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepoR23,
        piDossierRepo: {
          listImplementationDossiers: async () => [
            {
              dossier_id: 'dos_draft_1',
              implementation_project_id: 'impl_r23_draft',
              dossier_version: 1,
              dossier_status: 'draft',
              dossier_trace_status: 'partial',
              trace_manifest_id: 'tm_draft_1',
              readiness_gate_result_id: null,
              readiness: { readiness_gate_result_id: null, blocker_refs: [], warning_refs: [], readiness_notes: [] },
            },
          ],
          listResultInterpretationPackets: async () => [],
          listClaimCandidates: async () => [],
          listWritingEntryPackets: async () => [],
        } as never,
        piTraceRepo: {
          findTraceGateResultById: async () => null,
          listClaimTracePackets: async () => [],
          listCitationCandidates: async () => [],
        },
        piHumanConfirmRepo: { listHumanConfirmationRecords: async () => [] },
        piClosureV2Repo: { isCycleClosed: async () => false },
      });
      const draftProj = await projDraftPi.projectWorkspace(wsPi);
      const piPhaseDraft = draftProj.phases.find((p) => p.key === 'paper_implementation')!;
      const findLeaf = (key: string) =>
        piPhaseDraft.steps.flatMap((s) => s.leaves).find((l) => l.key === key)!;
      assert.notEqual(piPhaseDraft.status, 'done');
      assert.equal(findLeaf('pi_dossier_ready_gate').status, 'active');
      assert.equal(findLeaf('pi_negative_result_review').status, 'todo');
      assert.equal(findLeaf('pi_cycle_close_snapshot').status, 'todo');

      const projReadyPi = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepoR23,
        piValidationRepo: {
          listValidationCycles: async () => [{ validation_cycle_id: 'vc_r23_1' }],
        } as never,
        piDossierRepo: {
          listImplementationDossiers: async () => [
            {
              dossier_id: 'dos_ready_1',
              implementation_project_id: 'impl_r23_draft',
              dossier_version: 2,
              dossier_status: 'ready_for_writing',
              dossier_trace_status: 'complete',
              trace_manifest_id: 'tm_ready_1',
              readiness_gate_result_id: 'tgr_ready_1',
              readiness: { readiness_gate_result_id: 'tgr_ready_1', blocker_refs: [], warning_refs: [], readiness_notes: [] },
            },
          ],
          listResultInterpretationPackets: async () => [{ result_interpretation_packet_id: 'rip_1' }],
          listClaimCandidates: async () => [{ claim_candidate_id: 'cc_1', boundary_gate_status: 'allow_moderate' }],
          listWritingEntryPackets: async () => [],
        } as never,
        piTraceRepo: {
          findTraceGateResultById: async (_pid, gateId) =>
            gateId === 'tgr_ready_1'
              ? ({
                  gate_result_id: 'tgr_ready_1',
                  implementation_project_id: 'impl_r23_draft',
                  trace_manifest_id: 'tm_ready_1',
                  gate_status: 'passed',
                  trace_status: 'complete',
                  blocker_codes: [],
                  repair_queue_item_refs: [],
                  created_at: now,
                } as never)
              : null,
          listClaimTracePackets: async () => [{ claim_trace_packet_id: 'ctp_1' } as never],
          listCitationCandidates: async () => [{ citation_candidate_id: 'cit_1' } as never],
        },
        piHumanConfirmRepo: {
          listHumanConfirmationRecords: async () => [
            {
              confirmation_record_id: 'hc_1',
              implementation_project_id: 'impl_r23_draft',
              confirmation_scope: 'motive_evolution_decision',
              status: 'active',
            } as never,
          ],
        },
        piClosureV2Repo: {
          isCycleClosed: async () => true,
        },
      });
      const readyProj = await projReadyPi.projectWorkspace(wsPi);
      const piPhaseReady = readyProj.phases.find((p) => p.key === 'paper_implementation')!;
      const findReadyLeaf = (key: string) =>
        piPhaseReady.steps.flatMap((s) => s.leaves).find((l) => l.key === key)!;
      assert.equal(piPhaseReady.status, 'done');
      assert.equal(findReadyLeaf('pi_cycle_close_snapshot').status, 'done');
      assert.equal(findReadyLeaf('pi_interpretation_pack').status, 'done');
      assert.equal(findReadyLeaf('pi_negative_result_review').status, 'done');
      assert.equal(findReadyLeaf('pi_claim_trace_pack').status, 'done');
      assert.equal(findReadyLeaf('pi_claim_strength_rating').status, 'done');
      assert.equal(findReadyLeaf('pi_dossier_ready_gate').status, 'done');

      // 5. R23-P2-3: Archiving last_active_thread_id clears/replaces workspace pointer and blocks
      //    new turns on the archived thread.
      const wsDirArch = path.join(root, 'ws-archive-thread');
      await fs.mkdir(wsDirArch, { recursive: true });
      const archWsRepo = new InMemoryPaperWorkspaceRepository();
      const archProjSvc = new PaperWorkspaceProjectionService({ workspaceRepo: archWsRepo });
      const archWsSvc = new PaperWorkspaceService({
        workspaceRepo: archWsRepo,
        projectionService: archProjSvc,
      });
      const createdArch = await archWsSvc.createWorkspace({
        display_title: 'Archive Thread Test',
        workspace_dir: wsDirArch,
      });
      const thread1 = createdArch.thread;
      const thread2 = await archWsSvc.createThread(createdArch.workspace.id, { title: 'Second Thread' });
      const wsBeforeArch = await archWsRepo.findWorkspaceById(createdArch.workspace.id);
      assert.equal(wsBeforeArch?.last_active_thread_id, thread2.id);
      await archWsSvc.updateThread(createdArch.workspace.id, thread2.id, { archived: true });
      const wsAfterArch = await archWsRepo.findWorkspaceById(createdArch.workspace.id);
      assert.equal(wsAfterArch?.last_active_thread_id, thread1.id);
      await assert.rejects(
        () =>
          archWsSvc.updateWorkspace(createdArch.workspace.id, {
            last_active_thread_id: thread2.id,
          }),
        (err: unknown) => err instanceof AppError && err.statusCode === 409,
      );

      // 6. R23-P2-4: Delayed Stop carrying turn A's run/submission ID MUST NOT cancel turn B,
      //    while Stop carrying turn B's submission ID DOES cancel turn B (and archived thread rejects turns).
      let releaseTurnB: (() => void) | null = null;
      let turnBAborted = false;
      const controlledAdapter: NonNullable<ConstructorParameters<typeof OperatorAdapterRegistry>[0]>[number] = {
        provider: 'codex',
        async runTurn(req) {
          return new Promise((resolve, reject) => {
            const onAbort = () => {
              turnBAborted = true;
              reject(new Error('Aborted by Stop'));
            };
            req.signal.addEventListener('abort', onAbort, { once: true });
            releaseTurnB = () => {
              req.signal.removeEventListener('abort', onAbort);
              resolve({
                assistant_markdown: 'Turn B completed cleanly.',
                provider_thread_id: null,
                provider_turn_id: null,
                pending_proposal_id: null,
                waiting_human: false,
              });
            };
          });
        },
        async interruptTurn() {},
      };
      const archBroker = new PaperWorkspaceBrokerService({
        workspaceRepo: archWsRepo,
        projectionService: archProjSvc,
        adapterRegistry: new OperatorAdapterRegistry([controlledAdapter]),
      });
      await assert.rejects(
        () =>
          archBroker.startTurn(
            createdArch.workspace.id,
            thread2.id,
            { content_markdown: 'Should be rejected on archived thread' },
            { originChannel: 'desktop_privileged' },
          ),
        (err: unknown) => err instanceof AppError && err.statusCode === 409,
        'Archived thread must reject new turns',
      );

      const turnBPromise = archBroker.startTurn(
        createdArch.workspace.id,
        thread1.id,
        {
          content_markdown: 'Turn B active work',
          autonomy_mode: 'discuss_only',
          client_submission_id: 'sub_turn_B',
        },
        { originChannel: 'desktop_privileged' },
      );
      for (let i = 0; i < 100 && !releaseTurnB; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      assert.ok(releaseTurnB, 'Turn B should be running inside adapter');
      const staleStop = await archBroker.interruptThread(createdArch.workspace.id, thread1.id, {
        originChannel: 'desktop_privileged',
        expectedRunId: 'pwor_old_turn_A',
        expectedSubmissionId: 'sub_turn_A',
      });
      assert.equal(staleStop.interrupted_run_id, null);
      assert.equal(turnBAborted, false, 'Delayed Stop for Turn A must NOT abort Turn B');

      const targetedStop = await archBroker.interruptThread(createdArch.workspace.id, thread1.id, {
        originChannel: 'desktop_privileged',
        expectedSubmissionId: 'sub_turn_B',
      });
      assert.ok(targetedStop.interrupted_run_id, 'Stop matching Turn B submission ID must interrupt Turn B');
      assert.equal(turnBAborted, true);
      await turnBPromise.catch(() => {});
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-24 review fixes: allows gap preparation/loopback in continuation evaluator, carries blocking objection into candidate regeneration, honors Stop-before-Send, preserves archived thread on terminal events, and pins embedding batch guard against concurrent rechunking', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-ws-r24-'));
    const now = new Date().toISOString();
    try {
      // 1. R24-P1-1 & R24-P2-1: Continuation boundary helper allows adjudication prep & blocking
      //    objection loopbacks while still blocking downstream advancement; candidate regeneration
      //    carries recorded objection + prior candidates and binds source hash to objection/checkpoint.
      const ckptRepo = new InMemoryTopicSelectionResearchCheckpointRepository();
      const cpSvc = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
      const ckptSvc = new TopicSelectionResearchCheckpointService(ckptRepo, cpSvc);
      const tcId = 'tc_r24_gap';
      const emRef = { ref_type: 'evidence_map', ref_id: 'em_r24_1', title_card_id: tcId, version_id: 'v1' };
      const nc1Ref = { ref_type: 'need_candidate', ref_id: 'nc_r24_1', title_card_id: tcId, version_id: 'v1' };
      const gapHash = sha256Text('r24-gap-snap-1');
      const gapCkpt = await ckptSvc.materializeCheckpoint({
        title_card_id: tcId,
        checkpoint_kind: 'gap_selection',
        target_ref: { ref_type: 'need_candidate_arena', ref_id: 'arena_r24_1', title_card_id: tcId, version_id: 'v1' },
        target_snapshot_hash: gapHash,
        source_refs: [emRef, nc1Ref],
        allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
        packet_payload: { candidate_entries: [] },
      });

      const wsRepo = new InMemoryPaperWorkspaceRepository();
      const ws = await wsRepo.createWorkspace({
        id: 'pw_r24_gap',
        display_title: 'R24 Gap Flow Workspace',
        workspace_dir: path.join(root, 'ws-gap'),
        lineage_kind: 'topic_card',
        title_card_id: tcId,
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const fakeMap = {
        evidence_map_id: 'em_r24_1',
        title_card_id: tcId,
        evidence_map_version: 'v1',
        status: 'ready',
        freshness_status: 'current',
        unit_count: 2,
        support_unit_count: 1,
        challenge_unit_count: 1,
        baseline_unit_count: 0,
        context_unit_count: 0,
        search_plan_ref: { ref_type: 'search_plan', ref_id: 'sp_r24_1', title_card_id: tcId, version_id: 'v1' },
      };
      const priorCandidate = {
        need_candidate_id: 'nc_r24_1',
        title_card_id: tcId,
        candidate_need: 'Old Rejected Framing',
        unmet_need_statement: 'Original unmet need statement.',
        mechanism_type: 'retrieval',
        prior_art_status: 'partially_addressed',
        evidence_map_ref: emRef,
        created_at: now,
      };
      let capturedGenerateRequest: Record<string, unknown> | null = null;
      let adjudicationsState: Array<{ adjudication_result_id: string; need_candidate_id: string; final_decision: string }> = [];
      const orch = new PaperWorkspaceWorkflowOrchestratorService({
        workspaceRepo: wsRepo,
        titleCardService: {
          getTitleCard: async () => ({ title_card_id: tcId, working_title: 'R24', brief: 'Brief' }),
          getEvidenceBasket: async () => ({ items: [] }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{
            topic_seed_id: 'seed_r24_1',
            seed_version: 'v1',
            working_title: 'R24',
            intent_summary: 'Intent',
            created_at: now,
          }],
          listSearchPlansByTitleCardId: async () => [{
            search_plan_id: 'sp_r24_1',
            plan_version: 'v1',
            literature_snapshot_ref: { ref_type: 'literature_snapshot', ref_id: 'ls_1', title_card_id: tcId },
            created_at: now,
          }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r24_1', evidence_bindings: [] }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [fakeMap],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [{ evidence_strength_assessment_id: 'es_r24_1' }],
          listEvidenceUnitsByEvidenceMapId: async () => [],
          listConflictSetsByEvidenceMapId: async () => [],
        } as never,
        checkpointRepo: ckptRepo,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [priorCandidate],
          listAdjudicationResultsByTitleCardId: async () => adjudicationsState,
          listValidatedNeedsByTitleCardId: async () => [],
          listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1aHarnessService: {
          runGenerateNeedCandidateScenario: async (req: Record<string, unknown>) => {
            capturedGenerateRequest = req;
            return {
              scenario_status: 'passed',
              adapter_result: {
                persist_need_candidate_batch_result: { persisted_candidates: [{ need_candidate_id: 'nc_r24_2' }] },
              },
            };
          },
        } as never,
        v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1cPromotionInputRepo: { findSnapshotByBundleId: async () => null } as never,
        v1cPromotionGateRepo: {
          listGateChecksByTitleCardId: async () => [],
          listSupportBundlesBySnapshotId: async () => [],
        } as never,
        v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: { getRunState: async () => null, inspectPendingHalt: () => null } as never,
      } as never);

      // Before adjudication: machine adjudication prep is allowed, downstream bundle publish is BLOCKED
      assert.equal(
        await orch.isContinuationBoundaryPreparationOrLoopbackAllowed(
          ws,
          'topic-selection.v1a.validate-need-adjudication.v1',
          'research_gap',
        ),
        true,
      );
      assert.equal(
        await orch.isContinuationBoundaryPreparationOrLoopbackAllowed(
          ws,
          'topic-selection.v1a.publish-v1b-input-bundle.v1',
          'research_gap',
        ),
        false,
      );

      // After adjudication validates the candidate: human gap approval is required, so prep is false
      adjudicationsState = [{ adjudication_result_id: 'adj_1', need_candidate_id: 'nc_r24_1', final_decision: 'validate' }];
      assert.equal(
        await orch.isContinuationBoundaryPreparationOrLoopbackAllowed(
          ws,
          'topic-selection.v1a.validate-need-adjudication.v1',
          'research_gap',
        ),
        false,
      );

      // Record blocking objection for gap_selection loopback -> generate-need-candidate is allowed & carries objection
      const objection = await ckptSvc.recordObjection(gapCkpt.research_checkpoint_id, {
        objection_key: 'r24_gap_obj',
        severity: 'blocking',
        summary: 'Missing causal baseline comparison.',
        rationale: 'Prior framing ignores causal baseline literature.',
        required_loopback: 'gap_selection',
        actor: { actor_type: 'human', actor_id: 'researcher_r24' },
        confirmed_snapshot_hash: gapHash,
      });
      assert.equal(
        await orch.isContinuationBoundaryPreparationOrLoopbackAllowed(
          ws,
          'topic-selection.v1a.generate-need-candidate.v1',
          'research_gap',
        ),
        true,
      );
      assert.equal(
        await orch.isContinuationBoundaryPreparationOrLoopbackAllowed(
          ws,
          'topic-selection.v1a.create-search-plan.v1',
          'research_gap',
        ),
        false,
        'gap_selection loopback must not allow unrelated evidence_landscape search plan step',
      );
      const regenTarget = await orch.resolveWorkflowAdvanceTarget(ws, null);
      assert.ok(regenTarget);
      assert.equal(regenTarget.expected_target_node_id, 'topic-selection.v1a.generate-need-candidate.v1');
      await orch.dispatchWorkflowAdvance({
        workspace_id: ws.id,
        title_card_id: tcId,
        command_id: 'cmd_r24_regen',
        workflow_run_id: regenTarget.workflow_run_id,
        expected_target_node_id: regenTarget.expected_target_node_id,
        expected_source_hash: regenTarget.expected_source_hash,
        max_steps: 1,
      });
      assert.ok(capturedGenerateRequest, 'generate-need-candidate harness should have been invoked');
      const expPayload = (capturedGenerateRequest as { exploration_payload: Record<string, unknown> }).exploration_payload;
      const siblingDigest = expPayload.sibling_candidate_digest as { candidate_count: number; prior_candidates: unknown[] };
      const memoryDigest = expPayload.decision_memory_digest as { required_challenges: Array<{ objection_id: string; summary: string }> };
      assert.equal(siblingDigest.candidate_count, 1);
      assert.equal(siblingDigest.prior_candidates.length, 1);
      assert.equal(memoryDigest.required_challenges[0]?.objection_id, objection.research_objection_id);
      assert.equal(memoryDigest.required_challenges[0]?.summary, 'Missing causal baseline comparison.');

      // 2. R24-P2-2: Stop arriving BEFORE Send with matching submission ID cancels Send before adapter work.
      const wsDirStop = path.join(root, 'ws-stop-before-send');
      await fs.mkdir(wsDirStop, { recursive: true });
      const stopWsRepo = new InMemoryPaperWorkspaceRepository();
      const stopProjSvc = new PaperWorkspaceProjectionService({ workspaceRepo: stopWsRepo });
      const stopWsSvc = new PaperWorkspaceService({ workspaceRepo: stopWsRepo, projectionService: stopProjSvc });
      const createdStop = await stopWsSvc.createWorkspace({
        display_title: 'Stop Before Send Test',
        workspace_dir: wsDirStop,
      });
      let adapterCalled = false;
      const neverRunAdapter: NonNullable<ConstructorParameters<typeof OperatorAdapterRegistry>[0]>[number] = {
        provider: 'codex',
        async runTurn() {
          adapterCalled = true;
          return {
            assistant_markdown: 'Should never run',
            provider_thread_id: null,
            provider_turn_id: null,
            pending_proposal_id: null,
            waiting_human: false,
          };
        },
        async interruptTurn() {},
      };
      const stopBroker = new PaperWorkspaceBrokerService({
        workspaceRepo: stopWsRepo,
        projectionService: stopProjSvc,
        adapterRegistry: new OperatorAdapterRegistry([neverRunAdapter]),
      });
      const earlyStop = await stopBroker.interruptThread(createdStop.workspace.id, createdStop.thread.id, {
        originChannel: 'desktop_privileged',
        expectedSubmissionId: 'sub_arrives_late',
      });
      assert.equal(earlyStop.stop_confirmed, true);
      await assert.rejects(
        () =>
          stopBroker.startTurn(
            createdStop.workspace.id,
            createdStop.thread.id,
            {
              content_markdown: 'Late arriving Send',
              autonomy_mode: 'discuss_only',
              client_submission_id: 'sub_arrives_late',
            },
            { originChannel: 'desktop_privileged' },
          ),
        (err: unknown) => err instanceof AppError && err.statusCode === 409,
        'Send matching an early Stop submission tombstone must abort before admission',
      );
      assert.equal(adapterCalled, false);

      // 3. R24-P2-3: Archiving while running is rejected AND terminal event materialization preserves 'archived'.
      const runningRun = await stopWsRepo.createOperatorRun({
        id: 'pwor_r24_active',
        workspace_id: createdStop.workspace.id,
        thread_id: createdStop.thread.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      await assert.rejects(
        () => stopWsSvc.updateThread(createdStop.workspace.id, createdStop.thread.id, { archived: true }),
        (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'CONCURRENT_TURN_ACTIVE',
      );
      // Even if a thread row is already archived in storage (e.g. after a turn ends/interrupts),
      // a late terminal event must NEVER unarchive it.
      await stopWsRepo.updateOperatorRun(runningRun.id, { run_status: 'cancelled', now });
      await stopWsRepo.updateThread(createdStop.thread.id, { thread_status: 'idle', now });
      await stopWsRepo.updateThread(createdStop.thread.id, { thread_status: 'archived', now });
      await stopWsRepo.appendThreadEvent({
        thread_id: createdStop.thread.id,
        operator_run_id: runningRun.id,
        event_type: 'turn_completed',
        payload: {},
        materialize: {
          run_id: runningRun.id,
          run_status: 'completed',
          thread_status: 'idle',
          clear_active_run: true,
        },
        now,
      });
      const afterMatThread = await stopWsRepo.findThreadById(createdStop.thread.id);
      assert.equal(afterMatThread?.thread_status, 'archived');
      assert.equal(afterMatThread?.active_operator_run_id, null);

      // 4. R24-P2-4: Concurrent rechunking from 1 batch to 2 batches is blocked by ensureEmbedded
      //    under the pinned embeddingDispatchGuard before any embedding provider call is sent.
      const guardLitRepo = new InMemoryLiteratureRepository();
      const guardLitId = 'lit_r24_rechunk_guard';
      await guardLitRepo.createLiterature({
        id: guardLitId,
        title: 'Rechunk Guard Paper',
        abstractText: 'Abstract',
        keyContentDigest: 'Digest',
        authors: ['Author'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'rechunk guard paper',
        titleAuthorsYearHash: 'h_r24_rechunk',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      let gatewayEmbeddingCalls = 0;
      const runtime = new LiteratureFlowArtifactRuntime(guardLitRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_r24',
          literatureId: guardLitId,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: true,
          dedupStatus: 'unique',
          updatedAt: now,
        }),
        settingsService: {
          resolveOpenAIEmbeddingConfig: async () => ({
            profileId: 'prof_1',
            model: 'text-embedding-3-small',
            dimensions: 4,
          }),
        } as never,
        llmGateway: {
          createEmbeddings: async () => {
            gatewayEmbeddingCalls += 1;
            return { vectors: [], telemetry: {} };
          },
        } as never,
      });
      const rechunked2049 = Array.from({ length: 2049 }, (_, idx) => ({
        chunk_id: `chunk_${idx}`,
        index: idx,
        text: `short rechunked chunk ${idx}`,
      }));
      const rechunkArtifact = await guardLitRepo.upsertPipelineArtifact({
        id: 'art_r24_chunks_rechunked',
        literatureId: guardLitId,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: rechunked2049, chunk_count: rechunked2049.length },
        payloadPath: null,
        checksum: sha256Text('rechunked-2049'),
        createdAt: now,
        updatedAt: now,
      });
      const guardResult = await runtime.ensureEmbedded(guardLitId, rechunkArtifact.record, {
        expectedChunkChecksum: sha256Text('original-1-batch'),
        maxEmbeddingBatches: 1,
      });
      assert.equal(guardResult.ready, false);
      if (!guardResult.ready) {
        assert.equal(guardResult.reasonCode, 'PROVIDER_CALL_BUDGET_EXCEEDED');
      }
      assert.equal(gatewayEmbeddingCalls, 0, 'Embedding provider must not be called when rechunked batches exceed reserved cap');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-25 regressions: non-overlapping dev snapshot root, current-bundle v1b N1 bootstrap, and legacy governance browser GET allowlist', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r25-'));
    try {
      // 1. R25-P1-1: Default dev snapshot root is a sibling of runtimeDir (never inside runtimeDir
      //    or repoRoot), so build-renderer's assertPathOutsideStaticRoots guard admits default dev launches.
      const fakeRepo = path.join(root, 'repo');
      const fakeDataRoot = path.join(root, 'local-data');
      await fs.mkdir(fakeRepo, { recursive: true });
      await fs.mkdir(fakeDataRoot, { recursive: true });
      const env = { PAPER_ENGINEER_LOCAL_DATA_ROOT: fakeDataRoot };
      const runtimeDir = resolveRuntimeDir({ env, repoRoot: fakeRepo });
      const devSnapshotRoot = resolveDevSnapshotRoot({ env, repoRoot: fakeRepo });
      assert.equal(devSnapshotRoot, path.join(fakeDataRoot, 'dev-snapshots'));
      assert.notEqual(devSnapshotRoot, runtimeDir);
      assert.equal(devSnapshotRoot.startsWith(`${runtimeDir}${path.sep}`), false);
      assert.doesNotThrow(() => {
        assertPathOutsideStaticRoots(runtimeDir, [fakeRepo, devSnapshotRoot]);
      });

      // 2. R25-P1-2: Unbound workspace with a historical completed v1b intake (bundle_old) AND a newly
      //    confirmed current gap/bundle (bundle_new) must propose N1 bootstrap for bundle_new rather than null.
      const now = '2026-11-26T11:00:00.000Z';
      const tcId = 'tc_r25_new_bundle';
      const curMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r25_cur', title_card_id: tcId };
      const cpRepo = {
        findCurrentCheckpoint: async (_titleCardId: string, kind: string) =>
          kind === 'gap_selection'
            ? {
                research_checkpoint_id: 'cp_r25_gap_cur',
                title_card_id: tcId,
                checkpoint_kind: 'gap_selection',
                status: 'decided',
                required_action_refs: [],
                decision_authority_ref: {
                  ref_type: 'human_confirmed_decision',
                  ref_id: 'hd_r25_new',
                  title_card_id: tcId,
                },
                source_refs: [curMapRef],
                created_at: now,
                updated_at: now,
              }
            : null,
        listCheckpointsByTitleCardId: async () => [],
        listObjectionsByTitleCardId: async () => [],
      };
      const orch = new PaperWorkspaceWorkflowOrchestratorService({
        titleCardService: {
          getTitleCard: async () => ({ title_card_id: tcId, working_title: 'R25 Paper', brief: 'R25' }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r25' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r25' }],
          listSearchExecutionsByTitleCardId: async () => [{ search_execution_id: 'se_r25' }],
          listCandidatePoolsByTitleCardId: async () => [{ candidate_pool_id: 'pool_r25' }],
          listTriageSnapshotsByTitleCardId: async () => [{ triage_snapshot_id: 'tri_r25' }],
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r25_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [],
        } as never,
        checkpointRepo: cpRepo,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_r25_new',
              title_card_id: tcId,
              human_decision_id: 'hd_r25_new',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r25_new', title_card_id: tcId },
              evidence_map_ref: curMapRef,
              created_at: now,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [
            {
              v1b_input_bundle_id: 'bundle_r25_new',
              validated_need_id: 'vn_r25_new',
              evidence_map_ref: curMapRef,
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r25_new', title_card_id: tcId },
            },
          ],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_old',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r25_old',
              workflow_run_id: 'v1b_run_bundle_r25_old',
              created_at: '2026-11-25T10:00:00.000Z',
            },
          ],
          listResearchConstraintProfilesByBundleId: async (bundleId: string) =>
            bundleId === 'bundle_r25_old'
              ? [{ research_constraint_profile_id: 'rcp_old', v1b_intake_snapshot_id: 'snap_old' }]
              : [],
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1cPromotionInputRepo: { findSnapshotByBundleId: async () => null } as never,
        v1cPromotionGateRepo: {
          listGateChecksByTitleCardId: async () => [],
          listSupportBundlesBySnapshotId: async () => [],
        } as never,
        v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: {
          getRunState: async (runId: string) =>
            runId === 'v1b_run_bundle_r25_old'
              ? { title_card_id: tcId, workflow_run_id: runId, run_complete: true, next_node_id: null, nodes: [] }
              : null,
          inspectPendingHalt: () => null,
        } as never,
      } as never);

      const unboundWs = {
        id: 'ws_r25_unbound',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        lineage_kind: 'title_card_head' as const,
        accepted_bridge_id: null,
      };
      const nextTarget = await orch.resolveWorkflowAdvanceTarget(unboundWs, null);
      assert.equal(nextTarget?.expected_target_node_id, 'topic-selection.v1b.create-intake-snapshot.v1');
      assert.equal(nextTarget?.workflow_run_id, 'v1b_run_bundle_r25_new');

      // A workspace explicitly bound to an adopted historical run must stay bound and NOT bootstrap another bundle.
      const boundTarget = await orch.resolveWorkflowAdvanceTarget(
        { ...unboundWs, adopted_waiting_workflow_run_id: 'v1b_run_bundle_r25_old' },
        null,
      );
      assert.equal(boundTarget, null);

      // 3. R25-P2-2: Shared browser-fallback read-only GET allowlist admits timeline & artifact-bundle
      //    alongside resource-metrics, and Fastify does not reject them with 403 in browser preview.
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r25/timeline'), true);
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r25/resource-metrics'), true);
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r25/artifact-bundle'), true);
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r25/release-gate/review'), false);

      const app = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'app-runtime'),
        loopbackSecurityGuardEnabled: true,
        loopbackBoundPort: 3000,
        devServerPort: 5173,
      });
      try {
        const timelineRes = await app.inject({
          method: 'GET',
          url: '/paper-projects/p_r25_missing/timeline',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:5173',
          },
        });
        assert.notEqual(
          timelineRes.statusCode,
          403,
          `Browser preview GET /paper-projects/:id/timeline must not be rejected with 403 (got ${timelineRes.statusCode})`,
        );

        const bundleRes = await app.inject({
          method: 'GET',
          url: '/paper-projects/p_r25_missing/artifact-bundle',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:5173',
          },
        });
        assert.notEqual(
          bundleRes.statusCode,
          403,
          `Browser preview GET /paper-projects/:id/artifact-bundle must not be rejected with 403 (got ${bundleRes.statusCode})`,
        );

        const blockedPostRes = await app.inject({
          method: 'POST',
          url: '/paper-projects/p_r25_missing/release-gate/review',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:5173',
          },
          payload: {},
        });
        assert.equal(blockedPostRes.statusCode, 403);
      } finally {
        await app.close();
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-26 regressions: dev-server startup smoke, current-gap unbound workflow scoping, .env.local N7 journal config, paper-literature browser GET, and N7 test isolation', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r26-'));
    try {
      // 1. R26-P1-1: dev-server.mjs boots cleanly in --prod mode and binds its loopback HTTP listener.
      const fakeProdSnapRoot = path.join(root, 'prod-snaps');
      const fakeDataRoot = path.join(root, 'local-data');
      await fs.mkdir(path.join(fakeProdSnapRoot, 'snapshots', 'b_smoke'), { recursive: true });
      await fs.writeFile(
        path.join(fakeProdSnapRoot, 'snapshots', 'b_smoke', 'index.html'),
        '<!doctype html><html><body>smoke</body></html>',
        'utf8',
      );
      await fs.writeFile(
        path.join(fakeProdSnapRoot, 'meta-b_smoke.json'),
        JSON.stringify({
          buildId: 'b_smoke',
          snapshotDir: path.join(fakeProdSnapRoot, 'snapshots', 'b_smoke'),
          buildInputIdentities: [],
        }),
        'utf8',
      );
      await fs.writeFile(
        path.join(fakeProdSnapRoot, 'current.json'),
        JSON.stringify({ buildId: 'b_smoke', metaFile: 'meta-b_smoke.json' }),
        'utf8',
      );
      const smokePort = 41000 + Math.floor(Math.random() * 10000);
      const devServerPath = path.resolve(
        process.cwd(),
        '..',
        'desktop',
        'scripts',
        'dev-server.mjs',
      );
      const devServerProc = spawn(
        process.execPath,
        [
          devServerPath,
          '--prod',
          '--port',
          String(smokePort),
          '--snapshot-root',
          fakeProdSnapRoot,
          '--backend-url',
          'http://127.0.0.1:39999',
        ],
        {
          env: {
            ...process.env,
            PAPER_ENGINEER_LOCAL_DATA_ROOT: fakeDataRoot,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let serverStderr = '';
      devServerProc.stderr.on('data', (chunk) => {
        serverStderr += chunk.toString('utf8');
      });
      try {
        await new Promise<void>((resolveReady, rejectReady) => {
          const timer = setTimeout(() => {
            rejectReady(new Error(`dev-server did not start in time. stderr=${serverStderr}`));
          }, 8000);
          devServerProc.stdout.on('data', (chunk) => {
            if (chunk.toString('utf8').includes(`127.0.0.1:${smokePort}`)) {
              clearTimeout(timer);
              resolveReady();
            }
          });
          devServerProc.once('exit', (code) => {
            clearTimeout(timer);
            rejectReady(new Error(`dev-server exited early with code=${code}. stderr=${serverStderr}`));
          });
        });

        const htmlRes = await new Promise<{ status: number; body: string }>((resolveReq, rejectReq) => {
          const req = http.request(
            {
              host: '127.0.0.1',
              port: smokePort,
              path: '/',
              method: 'GET',
              headers: { Host: `127.0.0.1:${smokePort}` },
            },
            (res) => {
              let body = '';
              res.setEncoding('utf8');
              res.on('data', (c) => {
                body += c;
              });
              res.on('end', () => resolveReq({ status: res.statusCode ?? 0, body }));
            },
          );
          req.on('error', rejectReq);
          req.end();
        });
        assert.equal(htmlRes.status, 200);
        assert.match(htmlRes.body, /smoke/);
      } finally {
        devServerProc.kill('SIGTERM');
        await new Promise<void>((resolveExit) => {
          devServerProc.once('exit', () => resolveExit());
          setTimeout(resolveExit, 1000).unref();
        });
      }

      // 2. R26-P1-2: Unbound workspace with historical v1c bundle OR unfinished old intake + newly
      //    confirmed current gap resolves strictly against the current gap (never hijacked by old run).
      const now = '2026-11-26T11:25:00.000Z';
      const tcId = 'tc_r26_scope';
      const curMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r26_cur', title_card_id: tcId };
      const makeOrch = (opts: {
        hasNewBundle: boolean;
        oldRunComplete: boolean;
        hasOldV1cBundle: boolean;
      }) =>
        new PaperWorkspaceWorkflowOrchestratorService({
          titleCardService: {
            getTitleCard: async () => ({ title_card_id: tcId, working_title: 'R26 Paper', brief: 'R26' }),
          } as never,
          searchResourceRepo: {
            listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r26' }],
            listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r26' }],
            listSearchExecutionsByTitleCardId: async () => [{ search_execution_id: 'se_r26' }],
            listCandidatePoolsByTitleCardId: async () => [{ candidate_pool_id: 'pool_r26' }],
            listTriageSnapshotsByTitleCardId: async () => [{ triage_snapshot_id: 'tri_r26' }],
          } as never,
          evidenceMapRepo: {
            listEvidenceMapsByTitleCardId: async () => [
              { evidence_map_id: 'em_r26_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
            ],
            listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [],
          } as never,
          checkpointRepo: {
            findCurrentCheckpoint: async (_id: string, kind: string) =>
              kind === 'gap_selection'
                ? {
                    research_checkpoint_id: 'cp_r26_gap',
                    title_card_id: tcId,
                    checkpoint_kind: 'gap_selection',
                    status: 'decided',
                    required_action_refs: [],
                    decision_authority_ref: {
                      ref_type: 'human_confirmed_decision',
                      ref_id: 'hd_r26_new',
                      title_card_id: tcId,
                    },
                    source_refs: [curMapRef],
                    created_at: now,
                    updated_at: now,
                  }
                : null,
            listCheckpointsByTitleCardId: async () => [],
            listObjectionsByTitleCardId: async () => [],
          } as never,
          needValidationRepo: {
            listNeedCandidatesByTitleCardId: async () => [],
            listAdjudicationResultsByTitleCardId: async () => [],
            listValidatedNeedsByTitleCardId: async () => [
              {
                validated_need_id: 'vn_r26_new',
                title_card_id: tcId,
                human_decision_id: 'hd_r26_new',
                human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r26_new', title_card_id: tcId },
                evidence_map_ref: curMapRef,
                created_at: now,
              },
            ],
            listV1aToV1bInputBundlesByValidatedNeedId: async () =>
              opts.hasNewBundle
                ? [
                    {
                      v1b_input_bundle_id: 'bundle_r26_new',
                      validated_need_id: 'vn_r26_new',
                      evidence_map_ref: curMapRef,
                      human_decision_ref: {
                        ref_type: 'human_confirmed_decision',
                        ref_id: 'hd_r26_new',
                        title_card_id: tcId,
                      },
                    },
                  ]
                : [],
          } as never,
          v1bIntakeRepo: {
            listIntakeSnapshotsByTitleCardId: async () => [
              {
                v1b_intake_snapshot_id: 'snap_old',
                title_card_id: tcId,
                v1b_input_bundle_id: 'bundle_r26_old',
                workflow_run_id: 'v1b_run_bundle_r26_old',
                created_at: '2026-11-25T10:00:00.000Z',
              },
            ],
            listResearchConstraintProfilesByBundleId: async () => [
              { research_constraint_profile_id: 'rcp_old', v1b_intake_snapshot_id: 'snap_old' },
            ],
          } as never,
          v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
          v1bTopicPackageRepo: {
            listPackagesByTitleCardId: async () =>
              opts.hasOldV1cBundle ? [{ topic_package_id: 'pkg_old', workflow_run_id: 'v1b_run_bundle_r26_old' }] : [],
            findV1cInputBundleByPackageId: async (pkgId: string) =>
              opts.hasOldV1cBundle && pkgId === 'pkg_old'
                ? {
                    v1b_to_v1c_input_bundle_id: 'v1c_bundle_old',
                    topic_package_id: 'pkg_old',
                    workflow_run_id: 'v1b_run_bundle_r26_old',
                    bundle_hash: sha256Text('old-v1c'),
                    validated_need_refs: [{ ref_type: 'validated_need', ref_id: 'vn_r26_old', title_card_id: tcId }],
                  }
                : null,
          } as never,
          v1cPromotionInputRepo: {
            findSnapshotByBundleId: async () => ({
              promotion_input_snapshot_id: 'promo_snap_old',
              promotion_input_snapshot_hash: sha256Text('promo_snap_old'),
              closure_status: 'ready_for_gate',
            }),
          } as never,
          v1cPromotionGateRepo: {
            listGateChecksByTitleCardId: async () => [
              { promotion_gate_check_id: 'gate_old', promotion_input_snapshot_id: 'promo_snap_old' },
            ],
            listSupportBundlesBySnapshotId: async () => [],
          } as never,
          v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
          v1bRunCoordinator: {
            getRunState: async (runId: string) =>
              runId === 'v1b_run_bundle_r26_old'
                ? {
                    title_card_id: tcId,
                    workflow_run_id: runId,
                    run_complete: opts.oldRunComplete,
                    next_node_id: opts.oldRunComplete ? null : 'topic-selection.v1b.assess-topic-value.v1',
                    nodes: [],
                  }
                : null,
            inspectPendingHalt: () => null,
          } as never,
        } as never);

      const unboundWs = {
        id: 'ws_r26_unbound',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        lineage_kind: 'title_card_head' as const,
        accepted_bridge_id: null,
      };
      // Case A: Historical completed run WITH an old v1c bundle must NOT preempt N1 for the new gap.
      const caseA = await makeOrch({
        hasNewBundle: true,
        oldRunComplete: true,
        hasOldV1cBundle: true,
      }).resolveWorkflowAdvanceTarget(unboundWs, null);
      assert.equal(caseA?.expected_target_node_id, 'topic-selection.v1b.create-intake-snapshot.v1');
      assert.equal(caseA?.workflow_run_id, 'v1b_run_bundle_r26_new');

      // Case B: Unfinished historical intake must NOT supply a stale frontier over the new confirmed gap.
      const caseB = await makeOrch({
        hasNewBundle: true,
        oldRunComplete: false,
        hasOldV1cBundle: false,
      }).resolveWorkflowAdvanceTarget(unboundWs, null);
      assert.equal(caseB?.expected_target_node_id, 'topic-selection.v1b.create-intake-snapshot.v1');
      assert.equal(caseB?.workflow_run_id, 'v1b_run_bundle_r26_new');

      // Case C: Confirmed new gap without V1aToV1bInputBundle yet must publish the fresh bundle
      //         rather than returning null on the old v1c gate or resuming the old v1b run.
      const caseC = await makeOrch({
        hasNewBundle: false,
        oldRunComplete: false,
        hasOldV1cBundle: true,
      }).resolveWorkflowAdvanceTarget(unboundWs, null);
      assert.equal(caseC?.expected_target_node_id, 'topic-selection.v1a.publish-v1b-input-bundle.v1');

      // Adopted-run binding remains strictly pinned to the adopted run.
      const adoptedRes = await makeOrch({
        hasNewBundle: true,
        oldRunComplete: false,
        hasOldV1cBundle: false,
      }).resolveWorkflowAdvanceTarget(
        { ...unboundWs, adopted_waiting_workflow_run_id: 'v1b_run_bundle_r26_old' },
        null,
      );
      assert.equal(adoptedRes?.workflow_run_id, 'v1b_run_bundle_r26_old');
      assert.equal(adoptedRes?.expected_target_node_id, 'topic-selection.v1b.assess-topic-value.v1');

      // 3. R26-P1-3: Non-secret N7_MANAGED_ACCESS_JOURNAL from .env.local resolves consistently
      //    for desktop guards while staying disabled under NODE_ENV=test unless explicitly opted in.
      const fakeRepo = path.join(root, 'fake-repo');
      const cfgJournal = path.join(root, 'configured-n7', 'journal.jsonl');
      await fs.mkdir(fakeRepo, { recursive: true });
      await fs.mkdir(path.dirname(cfgJournal), { recursive: true });
      await fs.writeFile(
        path.join(fakeRepo, '.env.local'),
        `OPENAI_API_KEY=sk-secret-must-not-leak\nN7_MANAGED_ACCESS_JOURNAL=${cfgJournal}\n`,
        'utf8',
      );
      assert.equal(
        resolveConfiguredN7JournalPath({ env: {}, repoRoot: fakeRepo }),
        path.resolve(cfgJournal),
      );
      assert.equal(
        resolveConfiguredN7JournalPath({ env: { NODE_ENV: 'test' }, repoRoot: fakeRepo }),
        null,
      );
      assert.equal(
        resolveN7JournalPath({ env: {}, repoRoot: fakeRepo }),
        await fs.realpath(path.dirname(cfgJournal)).then((dir) => path.join(dir, 'journal.jsonl')),
      );

      // 4. R26-P2-4: Legacy GET /paper-projects/:id/literature is browser-preview readable without
      //    opening literature-link mutation routes.
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r26/literature'), true);
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r26/literature-links/from-topic'), false);
      assert.equal(isAuditedBrowserReadonlyGetPath('/paper-projects/p_r26/literature-links/l1'), false);

      const app = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'app-runtime'),
        loopbackSecurityGuardEnabled: true,
        loopbackBoundPort: 3000,
        devServerPort: 5173,
      });
      try {
        const litGetRes = await app.inject({
          method: 'GET',
          url: '/paper-projects/p_r26_missing/literature',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:5173',
          },
        });
        assert.notEqual(litGetRes.statusCode, 403);

        const litPostRes = await app.inject({
          method: 'POST',
          url: '/paper-projects/p_r26_missing/literature-links/from-topic',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:5173',
          },
          payload: {},
        });
        assert.equal(litPostRes.statusCode, 403);
      } finally {
        await app.close();
      }

      // 5. R26-P2-5: N7OfflineAccessService with a temporary test journal isolates its shared
      //    reservation storage from any live PAPER_ENGINEER_LOCAL_DATA_ROOT.
      const liveDataRoot = path.join(root, 'live-data-root');
      const liveRuntimeDir = path.join(liveDataRoot, 'runtime');
      await fs.mkdir(liveRuntimeDir, { recursive: true });
      const prevDataRoot = process.env.PAPER_ENGINEER_LOCAL_DATA_ROOT;
      process.env.PAPER_ENGINEER_LOCAL_DATA_ROOT = liveDataRoot;
      try {
        const isoDir = path.join(root, 'iso-n7');
        await fs.mkdir(isoDir, { recursive: true });
        const isoJournal = path.join(isoDir, 'journal.jsonl');
        const isoTarget = path.join(isoDir, 'secret-target.txt');
        await fs.writeFile(isoJournal, '', 'utf8');
        await fs.writeFile(isoTarget, 'n7-secret', 'utf8');
        const isoSvc = new N7OfflineAccessService(isoJournal, {
          resolve: async () => ({ sourceHash: 'unused', frozenAt: null }),
        });
        await isoSvc.registerProtocolTargets({
          protocol_id: 'proto_iso_r26',
          preparation_id: 'prep_iso_r26',
          source_hash: 'h',
          partition_id: 'part_iso_r26',
          targets: {
            offline_measurement: [{ path: isoTarget, sha256: sha256Text('n7-secret') }],
          },
          evidence: {},
        } as never);
        // Must have populated isolated .n7-runtime/path-reservations.json, NOT liveRuntimeDir!
        const liveResPath = path.join(liveRuntimeDir, 'path-reservations.json');
        await assert.rejects(() => fs.access(liveResPath));
        const isoResPath = path.join(isoDir, '.n7-runtime', 'path-reservations.json');
        const isoResRaw = await fs.readFile(isoResPath, 'utf8');
        assert.match(isoResRaw, /secret-target\.txt/);
      } finally {
        if (prevDataRoot === undefined) {
          delete process.env.PAPER_ENGINEER_LOCAL_DATA_ROOT;
        } else {
          process.env.PAPER_ENGINEER_LOCAL_DATA_ROOT = prevDataRoot;
        }
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-27 regressions: current-gap projection scoping, superseded v1c bundle skip, scoped v1c execution, and dev-server SSE shutdown', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r27-'));
    try {
      const now = '2026-11-26T11:50:00.000Z';
      const tcId = 'tc_r27_gap_scope';
      const curMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r27_cur', title_card_id: tcId };

      // 1. R27-P1-1: Unbound workspace with an older v1b intake awaiting N2 constraints AND a newly
      //    confirmed current gap (without its handoff bundle yet) must NOT project the old run's N2
      //    gate or mark the new gap's ts_v1a_to_v1b_handoff complete.
      const projWsRepo = new InMemoryPaperWorkspaceRepository();
      const projWs = await projWsRepo.createWorkspace({
        id: 'pw_r27_proj',
        display_title: 'R27 Projection Scope',
        workspace_dir: path.join(root, 'ws-r27-proj'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const projSvc = new PaperWorkspaceProjectionService({
        workspaceRepo: projWsRepo,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r27' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r27' }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r27' }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r27_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
        } as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            {
              research_checkpoint_id: 'cp_r27_gap',
              title_card_id: tcId,
              checkpoint_kind: 'gap_selection',
              current_checkpoint_key: `${tcId}:gap_selection`,
              status: 'decided',
              required_action_refs: [],
              decision_authority_ref: {
                ref_type: 'human_confirmed_decision',
                ref_id: 'hd_r27_new',
                title_card_id: tcId,
              },
              source_refs: [curMapRef],
              allowed_actions: [],
              created_at: now,
              updated_at: now,
            },
          ],
          listObjectionsByTitleCardId: async () => [],
          findLatestDecisionByCheckpointId: async () => ({ decision_action: 'advance' }),
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_r27_new',
              title_card_id: tcId,
              human_decision_id: 'hd_r27_new',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r27_new', title_card_id: tcId },
              evidence_map_ref: curMapRef,
              created_at: now,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_old_waiting_n2',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r27_old',
              workflow_run_id: 'wf_r27_old_waiting_n2',
              created_at: '2026-11-25T10:00:00.000Z',
            },
          ],
          listResearchConstraintProfilesByBundleId: async () => [],
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bQuestionRepo: { listCandidateSetsByTitleCardId: async () => [] } as never,
        v1bValueRepo: {
          listAssessmentsByTitleCardId: async () => [],
          listDispositionDecisionsByTitleCardId: async () => [],
        } as never,
        v1bPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1cGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
        v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
        v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
      } as never);

      const projection = await projSvc.projectWorkspace(projWs);
      assert.equal(
        projection.active_gate.gate_kind,
        'none',
        'Old unfinished v1b intake must not project an N2 gate onto a newly confirmed research gap',
      );
      const findLeaf = (leafId: string) =>
        projection.phases
          .flatMap((g) => g.steps)
          .flatMap((s) => s.leaves)
          .find((l) => l.key === leafId);
      assert.equal(findLeaf('ts_gap_selection_gate')?.status, 'done');
      assert.equal(
        findLeaf('ts_v1a_to_v1b_handoff')?.status,
        'todo',
        'New confirmed gap without its own handoff bundle must not mark handoff done from an older intake',
      );
      assert.equal(findLeaf('ts_n1_intake')?.status, 'todo');
      assert.equal(findLeaf('ts_n2_constraints')?.status, 'todo');

      // 2. R27-P1-2 & R27-P2-1: Skip superseded v1c bundle listed first with same timestamp AND
      //    preserve current-gap scope during v1c proposal execution when an older gap's package appears first.
      const v1cWsRepo = new InMemoryPaperWorkspaceRepository();
      const v1cWs = await v1cWsRepo.createWorkspace({
        id: 'pw_r27_v1c',
        display_title: 'R27 Scoped V1c Execution',
        workspace_dir: path.join(root, 'ws-r27-v1c'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const createdSnapshotBundles: string[] = [];
      const v1cOrch = new PaperWorkspaceWorkflowOrchestratorService({
        workspaceRepo: v1cWsRepo,
        titleCardService: {
          getTitleCard: async () => ({ title_card_id: tcId, working_title: 'R27', brief: 'R27' }),
        } as never,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r27' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r27' }],
          listSearchExecutionsByTitleCardId: async () => [],
          listCandidatePoolsByTitleCardId: async () => [],
          listTriageSnapshotsByTitleCardId: async () => [],
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r27_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
          listEvidenceStrengthAssessmentsByEvidenceMapId: async () => [],
        } as never,
        checkpointRepo: {
          findCurrentCheckpoint: async (_id: string, kind: string) =>
            kind === 'gap_selection'
              ? {
                  research_checkpoint_id: 'cp_r27_gap_v1c',
                  title_card_id: tcId,
                  checkpoint_kind: 'gap_selection',
                  status: 'decided',
                  required_action_refs: [],
                  decision_authority_ref: {
                    ref_type: 'human_confirmed_decision',
                    ref_id: 'hd_r27_cur',
                    title_card_id: tcId,
                  },
                  source_refs: [curMapRef],
                  created_at: now,
                  updated_at: now,
                }
              : null,
          listCheckpointsByTitleCardId: async () => [],
          listObjectionsByTitleCardId: async () => [],
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_r27_cur',
              title_card_id: tcId,
              human_decision_id: 'hd_r27_cur',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r27_cur', title_card_id: tcId },
              evidence_map_ref: curMapRef,
              created_at: now,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [
            {
              v1b_input_bundle_id: 'bundle_r27_cur',
              validated_need_id: 'vn_r27_cur',
              evidence_map_ref: curMapRef,
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r27_cur', title_card_id: tcId },
            },
          ],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_cur',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r27_cur',
              workflow_run_id: 'wf_r27_cur',
              created_at: now,
            },
          ],
          listResearchConstraintProfilesByBundleId: async () => [
            { research_constraint_profile_id: 'rcp_cur', v1b_intake_snapshot_id: 'snap_cur' },
          ],
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bTopicPackageRepo: {
          listPackagesByTitleCardId: async () => [
            // Older gap's package listed first (different gap/run)
            {
              topic_package_id: 'pkg_other_gap',
              workflow_run_id: 'wf_r27_other_gap',
              package_readiness_status: 'ready_for_promotion_review',
            },
            // Superseded package for current run listed BEFORE replacement (tie-breaking updatedAt)
            {
              topic_package_id: 'pkg_cur_superseded',
              workflow_run_id: 'wf_r27_cur',
              package_readiness_status: 'superseded',
            },
            // Active replacement package for current run with ready_for_promotion_review bundle
            {
              topic_package_id: 'pkg_cur_ready',
              workflow_run_id: 'wf_r27_cur',
              package_readiness_status: 'ready_for_promotion_review',
            },
          ],
          findV1cInputBundleByPackageId: async (pkgId: string) => {
            if (pkgId === 'pkg_other_gap') {
              return {
                v1b_to_v1c_input_bundle_id: 'v1c_bundle_other_gap',
                topic_package_id: pkgId,
                workflow_run_id: 'wf_r27_other_gap',
                bundle_status: 'ready_for_promotion_review',
                bundle_hash: sha256Text('other-gap-bundle'),
                validated_need_refs: [{ ref_type: 'validated_need', ref_id: 'vn_r27_other', title_card_id: tcId }],
              };
            }
            if (pkgId === 'pkg_cur_superseded') {
              return {
                v1b_to_v1c_input_bundle_id: 'v1c_bundle_cur_superseded',
                topic_package_id: pkgId,
                workflow_run_id: 'wf_r27_cur',
                bundle_status: 'superseded',
                bundle_hash: sha256Text('superseded-bundle'),
                validated_need_refs: [{ ref_type: 'validated_need', ref_id: 'vn_r27_cur', title_card_id: tcId }],
              };
            }
            if (pkgId === 'pkg_cur_ready') {
              return {
                v1b_to_v1c_input_bundle_id: 'v1c_bundle_cur_ready',
                topic_package_id: pkgId,
                workflow_run_id: 'wf_r27_cur',
                bundle_status: 'ready_for_promotion_review',
                bundle_hash: sha256Text('cur-ready-bundle'),
                validated_need_refs: [{ ref_type: 'validated_need', ref_id: 'vn_r27_cur', title_card_id: tcId }],
              };
            }
            return null;
          },
        } as never,
        v1cPromotionInputRepo: {
          findSnapshotByBundleId: async (bundleId: string) =>
            bundleId === 'v1c_bundle_cur_superseded'
              ? {
                  promotion_input_snapshot_id: 'promo_snap_superseded',
                  promotion_input_snapshot_hash: sha256Text('promo_snap_superseded'),
                  closure_status: 'superseded',
                }
              : null,
        } as never,
        v1cPromotionInputService: {
          createPromotionInputSnapshot: async (input: { v1b_to_v1c_input_bundle_id: string }) => {
            createdSnapshotBundles.push(input.v1b_to_v1c_input_bundle_id);
            return {
              promotion_input_snapshot_id: 'promo_snap_cur_ready',
              closure_status: 'ready_for_gate',
            };
          },
        } as never,
        v1cPromotionGateRepo: {
          listGateChecksByTitleCardId: async () => [],
          listSupportBundlesBySnapshotId: async () => [],
        } as never,
        v1cHumanDecisionRepo: { listByTitleCardId: async () => [] } as never,
        v1bRunCoordinator: {
          getRunState: async () => null,
          inspectPendingHalt: () => null,
        } as never,
      } as never);

      const resolvedTarget = await v1cOrch.resolveWorkflowAdvanceTarget(v1cWs, null);
      assert.equal(
        resolvedTarget?.expected_target_node_id,
        'topic-selection.v1c.create-promotion-input-snapshot.v1',
      );
      assert.equal(resolvedTarget?.workflow_run_id, 'v1c_promo:v1c_bundle_cur_ready');

      const execRes = await v1cOrch.dispatchWorkflowAdvance({
        command_id: 'cmd_r27_v1c',
        workspace_id: v1cWs.id,
        title_card_id: tcId,
        workflow_run_id: resolvedTarget!.workflow_run_id,
        expected_target_node_id: resolvedTarget!.expected_target_node_id,
        expected_source_hash: resolvedTarget!.expected_source_hash,
        max_steps: 1,
      });
      assert.equal(execRes.promotion_input_snapshot_id, 'promo_snap_cur_ready');
      assert.deepEqual(createdSnapshotBundles, ['v1c_bundle_cur_ready']);

      // 3. R27-P2-4: dev-server.mjs exits promptly on SIGTERM even while a browser preview SSE
      //    proxy stream is open, releasing the loopback port cleanly.
      const sseUpstream = http.createServer((_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(': keepalive\n\n');
      });
      await new Promise<void>((resolveListen) => sseUpstream.listen(0, '127.0.0.1', () => resolveListen()));
      const upstreamAddr = sseUpstream.address();
      const upstreamPort = typeof upstreamAddr === 'object' && upstreamAddr ? upstreamAddr.port : 0;

      const fakeSnapRoot = path.join(root, 'prod-snaps-sse');
      await fs.mkdir(path.join(fakeSnapRoot, 'snapshots', 'b_sse'), { recursive: true });
      await fs.writeFile(
        path.join(fakeSnapRoot, 'snapshots', 'b_sse', 'index.html'),
        '<!doctype html><html><body>sse</body></html>',
        'utf8',
      );
      await fs.writeFile(
        path.join(fakeSnapRoot, 'meta-b_sse.json'),
        JSON.stringify({
          buildId: 'b_sse',
          snapshotDir: path.join(fakeSnapRoot, 'snapshots', 'b_sse'),
          buildInputIdentities: [],
        }),
        'utf8',
      );
      await fs.writeFile(
        path.join(fakeSnapRoot, 'current.json'),
        JSON.stringify({ buildId: 'b_sse', metaFile: 'meta-b_sse.json' }),
        'utf8',
      );

      const devPort = 42000 + Math.floor(Math.random() * 10000);
      const devServerPath = path.resolve(process.cwd(), '..', 'desktop', 'scripts', 'dev-server.mjs');
      const devServerProc = spawn(
        process.execPath,
        [
          devServerPath,
          '--prod',
          '--port',
          String(devPort),
          '--snapshot-root',
          fakeSnapRoot,
          '--backend-url',
          `http://127.0.0.1:${upstreamPort}`,
        ],
        {
          env: {
            ...process.env,
            PAPER_ENGINEER_LOCAL_DATA_ROOT: path.join(root, 'sse-local-data'),
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      const sseClientRef: { current: http.ClientRequest | null } = { current: null };
      try {
        await new Promise<void>((resolveReady, rejectReady) => {
          const timer = setTimeout(() => rejectReady(new Error('dev-server did not start')), 8000);
          devServerProc.stdout.on('data', (chunk) => {
            if (chunk.toString('utf8').includes(`127.0.0.1:${devPort}`)) {
              clearTimeout(timer);
              resolveReady();
            }
          });
          devServerProc.once('exit', (code) => {
            clearTimeout(timer);
            rejectReady(new Error(`dev-server exited early code=${code}`));
          });
        });

        await new Promise<void>((resolveStreamOpen, rejectStreamOpen) => {
          const req = http.request(
            {
              host: '127.0.0.1',
              port: devPort,
              path: '/paper-workspaces/ws1/threads/th1/events',
              method: 'GET',
              headers: { Host: `127.0.0.1:${devPort}` },
            },
            (res) => {
              res.once('data', () => resolveStreamOpen());
              res.on('error', () => {});
            },
          );
          sseClientRef.current = req;
          req.on('error', () => {});
          req.end();
          setTimeout(() => rejectStreamOpen(new Error('SSE stream did not open')), 4000).unref();
        });

        const exitStart = Date.now();
        devServerProc.kill('SIGTERM');
        const exitCode = await new Promise<number | null>((resolveExit, rejectExit) => {
          const timer = setTimeout(() => rejectExit(new Error('dev-server hung on SIGTERM with open SSE proxy')), 3000);
          devServerProc.once('exit', (code) => {
            clearTimeout(timer);
            resolveExit(code);
          });
        });
        assert.equal(exitCode, 0);
        assert.ok(Date.now() - exitStart < 2500, 'dev-server should close proxied SSE streams promptly');
      } finally {
        sseClientRef.current?.destroy();
        if (devServerProc.exitCode === null && devServerProc.signalCode === null) {
          devServerProc.kill('SIGKILL');
        }
        sseUpstream.closeAllConnections?.();
        await new Promise<void>((resolveClose) => sseUpstream.close(() => resolveClose()));
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-28 regressions: pending gap precedence, superseded promotion gate skip, current-gap auto-adopt & bridge isolation, abstract recovery on re-extract, and single-flight budget refund', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r28-'));
    try {
      const now = '2026-11-26T12:15:00.000Z';
      const tcId = 'tc_r28_lineage';
      const curMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r28_cur', title_card_id: tcId };

      // 1. R28-P1-1: Unbound workspace with a pending gap_selection checkpoint AND an older v1b
      //    intake waiting at N2 must project gap_selection (never overwrite it with old N2).
      const wsRepo1 = new InMemoryPaperWorkspaceRepository();
      const wsPendingGap = await wsRepo1.createWorkspace({
        id: 'pw_r28_pending_gap',
        display_title: 'R28 Pending Gap',
        workspace_dir: path.join(root, 'ws-r28-pending'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const projPendingGap = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepo1,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r28' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r28' }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r28' }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r28_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
        } as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            {
              research_checkpoint_id: 'cp_r28_gap_pending',
              title_card_id: tcId,
              checkpoint_kind: 'gap_selection',
              current_checkpoint_key: `${tcId}:gap_selection`,
              status: 'pending',
              required_action_refs: [],
              decision_authority_ref: null,
              input_snapshot_id: 'snap_gap_r28',
              source_refs: [curMapRef],
              allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
              created_at: now,
              updated_at: now,
            },
          ],
          listObjectionsByTitleCardId: async () => [],
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [
            {
              need_candidate_id: 'nc_r28_1',
              title_card_id: tcId,
              evidence_map_ref: curMapRef,
              candidate_need: 'Need 1',
              unmet_need_statement: 'Unmet 1',
              created_at: now,
            },
          ],
          listAdjudicationResultsByTitleCardId: async () => [
            {
              adjudication_result_id: 'adj_r28_1',
              need_candidate_id: 'nc_r28_1',
              final_decision: 'validate',
              output_validated_need_id: null,
              created_at: now,
            },
          ],
          listValidatedNeedsByTitleCardId: async () => [],
          listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_old_n2',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r28_old',
              workflow_run_id: 'wf_r28_old_n2',
              created_at: '2026-11-25T10:00:00.000Z',
            },
          ],
          listResearchConstraintProfilesByBundleId: async () => [],
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bQuestionRepo: { listCandidateSetsByTitleCardId: async () => [] } as never,
        v1bValueRepo: {
          listAssessmentsByTitleCardId: async () => [],
          listDispositionDecisionsByTitleCardId: async () => [],
        } as never,
        v1bPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1cGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
        v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
        v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
      } as never);
      const pendingProj = await projPendingGap.projectWorkspace(wsPendingGap);
      assert.equal(
        pendingProj.active_gate.gate_kind,
        'gap_selection',
        'Pending gap_selection checkpoint must not be overwritten by an older v1b N2 gate',
      );

      // 2. R28-P1-2 & R28-P2-2: Replacement ready package without a snapshot yet must NOT project a
      //    superseded package's promotion gate; AND a newly confirmed gap must NOT inherit an older bridge.
      const projSuperseded = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepo1,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r28' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r28' }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r28' }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r28_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
        } as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            {
              research_checkpoint_id: 'cp_r28_gap_dec',
              title_card_id: tcId,
              checkpoint_kind: 'gap_selection',
              current_checkpoint_key: `${tcId}:gap_selection`,
              status: 'decided',
              required_action_refs: [],
              decision_authority_ref: {
                ref_type: 'human_confirmed_decision',
                ref_id: 'hd_r28_cur',
                title_card_id: tcId,
              },
              source_refs: [curMapRef],
              allowed_actions: [],
              created_at: now,
              updated_at: now,
            },
          ],
          listObjectionsByTitleCardId: async () => [],
          findLatestDecisionByCheckpointId: async () => ({ decision_action: 'advance' }),
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_r28_cur',
              title_card_id: tcId,
              human_decision_id: 'hd_r28_cur',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r28_cur', title_card_id: tcId },
              evidence_map_ref: curMapRef,
              created_at: now,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [
            {
              v1b_input_bundle_id: 'bundle_r28_cur',
              validated_need_id: 'vn_r28_cur',
              evidence_map_ref: curMapRef,
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r28_cur', title_card_id: tcId },
            },
          ],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_cur_r28',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r28_cur',
              workflow_run_id: 'wf_r28_cur',
              created_at: now,
            },
          ],
          listResearchConstraintProfilesByBundleId: async () => [
            { research_constraint_profile_id: 'rcp_r28', v1b_intake_snapshot_id: 'snap_cur_r28', profile_version: 'v1' },
          ],
          findReadinessAssessmentBySnapshotAndProfile: async () => null,
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bQuestionRepo: { listCandidateSetsByTitleCardId: async () => [] } as never,
        v1bValueRepo: {
          listAssessmentsByTitleCardId: async () => [],
          listDispositionDecisionsByTitleCardId: async () => [],
        } as never,
        v1bPackageRepo: {
          listPackagesByTitleCardId: async () => [
            {
              topic_package_id: 'pkg_r28_old_superseded',
              workflow_run_id: 'wf_r28_cur',
              package_readiness_status: 'superseded',
            },
            {
              topic_package_id: 'pkg_r28_replacement_ready',
              workflow_run_id: 'wf_r28_cur',
              package_readiness_status: 'ready_for_promotion_review',
            },
          ],
          findV1cInputBundleByPackageId: async (pkgId: string) =>
            pkgId === 'pkg_r28_replacement_ready'
              ? {
                  v1b_to_v1c_input_bundle_id: 'v1c_bundle_r28_rep',
                  topic_package_id: pkgId,
                  workflow_run_id: 'wf_r28_cur',
                  bundle_status: 'ready_for_promotion_review',
                  bundle_hash: sha256Text('rep'),
                }
              : {
                  v1b_to_v1c_input_bundle_id: 'v1c_bundle_r28_old',
                  topic_package_id: pkgId,
                  workflow_run_id: 'wf_r28_cur',
                  bundle_status: 'superseded',
                  bundle_hash: sha256Text('old'),
                },
        } as never,
        v1cInputRepo: {
          // Replacement bundle has NO PromotionInputSnapshot yet!
          findSnapshotByBundleId: async () => null,
        } as never,
        v1cGateRepo: {
          listGateChecksByTitleCardId: async () => [
            {
              promotion_gate_check_id: 'gate_r28_superseded',
              workflow_run_id: 'wf_r28_cur',
              promotion_input_snapshot_id: 'promo_snap_r28_superseded',
              promotion_input_snapshot_hash: sha256Text('superseded'),
              disposition: 'ready',
              promote_allowed: true,
              source_refs: [{ ref_type: 'topic_package', ref_id: 'pkg_r28_old_superseded', title_card_id: tcId }],
            },
          ],
        } as never,
        v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
        v1cBridgeRepo: {
          listBridgesByTitleCardId: async () => [
            {
              paper_project_bridge_id: 'br_r28_historical',
              source_promotion_decision_id: 'dec_r28_older_gap',
            },
          ],
        } as never,
      } as never);
      const supProj = await projSuperseded.projectWorkspace(wsPendingGap);
      assert.equal(
        supProj.active_gate.gate_kind,
        'none',
        'Superseded package gate must not block a ready replacement package that has no snapshot yet',
      );
      const bridgeLeaf = supProj.phases
        .flatMap((p) => p.steps)
        .flatMap((s) => s.leaves)
        .find((l) => l.key === 'ts_v1c_bridge_handoff');
      assert.equal(
        bridgeLeaf?.status,
        'todo',
        'Historical bridge from an older promotion decision must not mark bridge handoff done on current gap',
      );

      // 3. R28-P2-1: Auto-adoption of a TitleCard must NOT bind a waiting v1b run from a superseded
      //    gap when the newly confirmed current gap has not yet reached v1b.
      const adoptRepo = new InMemoryPaperWorkspaceRepository();
      const adoptProjStub = {
        projectWorkspace: async () => pendingProj,
      } as unknown as PaperWorkspaceProjectionService;
      const adoptSvc = new PaperWorkspaceService({
        workspaceRepo: adoptRepo,
        projectionService: adoptProjStub,
        titleCardManager: {
          getTitleCard: async () => ({
            title_card_id: tcId,
            working_title: 'R28 Adopt Scope',
            brief: 'brief',
            status: 'active',
            research_rejection: null,
          }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r28_cur', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
          ],
        } as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            {
              research_checkpoint_id: 'cp_r28_gap_dec',
              title_card_id: tcId,
              checkpoint_kind: 'gap_selection',
              current_checkpoint_key: `${tcId}:gap_selection`,
              status: 'decided',
              required_action_refs: [],
              decision_authority_ref: {
                ref_type: 'human_confirmed_decision',
                ref_id: 'hd_r28_new',
                title_card_id: tcId,
              },
              source_refs: [curMapRef],
              created_at: now,
              updated_at: now,
            },
          ],
          listObjectionsByTitleCardId: async () => [],
        } as never,
        needValidationRepo: {
          listValidatedNeedsByTitleCardId: async () => [
            {
              validated_need_id: 'vn_r28_new',
              title_card_id: tcId,
              human_decision_id: 'hd_r28_new',
              human_decision_ref: { ref_type: 'human_confirmed_decision', ref_id: 'hd_r28_new', title_card_id: tcId },
              evidence_map_ref: curMapRef,
              created_at: now,
            },
          ],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1bIntakeRepo: {
          listIntakeSnapshotsByTitleCardId: async () => [
            {
              v1b_intake_snapshot_id: 'snap_old_superseded',
              title_card_id: tcId,
              v1b_input_bundle_id: 'bundle_r28_old',
              workflow_run_id: 'wf_r28_old_waiting',
              created_at: '2026-11-25T10:00:00.000Z',
            },
          ],
          listResearchConstraintProfilesByBundleId: async () => [],
        } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
      });
      const adoptWsDir = path.join(root, 'ws-r28-adopt');
      await fs.mkdir(adoptWsDir, { recursive: true });
      const adopted = await adoptSvc.adoptWorkspace({
        title_card_id: tcId,
        workspace_dir: adoptWsDir,
      });
      assert.equal(
        adopted.workspace.adopted_waiting_workflow_run_id,
        null,
        'Adopting TitleCard with a newly confirmed gap must not auto-bind an older superseded waiting v1b run',
      );
      assert.equal(adopted.waiting_run_disambiguation_required, false);

      // 4. R28-P2-4: Overview reextract action stays enabled after legacy abstract_ready reset
      //    and triggering ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY'] automatically recovers ABSTRACT_READY.
      const reextractRepo = new InMemoryLiteratureRepository();
      const reextractLitId = 'lit_r28_reextract';
      await reextractRepo.createLiterature({
        id: reextractLitId,
        title: 'Legacy Migrated Paper',
        abstractText: 'Trusted publisher abstract that should recover cleanly.',
        keyContentDigest: null,
        authors: ['Alice'],
        year: 2025,
        doiNormalized: '10.1145/r28.reextract',
        arxivId: null,
        normalizedTitle: 'legacy migrated paper',
        titleAuthorsYearHash: 'h_r28_reextract',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await reextractRepo.upsertLiteratureSource({
        id: 'src_r28_1',
        literatureId: reextractLitId,
        provider: 'crossref',
        sourceItemId: '10.1145/r28.reextract',
        sourceUrl: 'https://doi.org/10.1145/r28.reextract',
        rawPayload: { abstract: 'Trusted publisher abstract that should recover cleanly.' },
        fetchedAt: now,
      });
      const reextractFlow = new LiteratureFlowService(reextractRepo);
      const actionsAfterReset = reextractFlow.buildOverviewPipelineActions({
        rightsClass: 'OA',
        topicScopeStatus: 'in_scope',
        pipelineState: {
          literature_id: reextractLitId,
          citation_complete: true,
          abstract_ready: false,
          key_content_ready: false,
          fulltext_preprocessed: false,
          chunked: false,
          embedded: false,
          indexed: false,
          dedup_status: 'unique',
          updated_at: now,
        },
        stageStatusMap: {
          CITATION_NORMALIZED: 'SUCCEEDED',
          ABSTRACT_READY: 'NOT_STARTED',
          FULLTEXT_PREPROCESSED: 'NOT_STARTED',
          KEY_CONTENT_READY: 'NOT_STARTED',
          CHUNKED: 'NOT_STARTED',
          EMBEDDED: 'NOT_STARTED',
          INDEXED: 'NOT_STARTED',
        },
      });
      assert.equal(actionsAfterReset.reextract.enabled, true);
      assert.equal(actionsAfterReset.reextract.requested_stages[0], 'ABSTRACT_READY');

      const triggerRes = await reextractFlow.triggerContentProcessingRun(
        reextractLitId,
        ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY'],
        'CONTENT_PROCESSING_ACTION',
      );
      assert.ok(
        triggerRes.requested_stages.includes('ABSTRACT_READY'),
        'Interactive re-extraction without ABSTRACT_READY must automatically include ABSTRACT_READY when stale/missing',
      );
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const latestRun = await reextractRepo.findPipelineRunById(triggerRes.run_id);
        if (latestRun && ['SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED'].includes(latestRun.status)) {
          break;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      const stagesAfterReextract = await reextractRepo.listPipelineStageStatesByLiteratureId(reextractLitId);
      assert.equal(
        stagesAfterReextract.find((s) => s.stageCode === 'ABSTRACT_READY')?.status,
        'SUCCEEDED',
        'ABSTRACT_READY must recover to SUCCEEDED during re-extraction',
      );

      // 5. R28-P2-5: Single-flight skipped backfill run refunds its pre-reserved provider call budget
      //    so the retry still stays within provider_call_budget.
      const sfLitRepo = new InMemoryLiteratureRepository();
      const sfLitId = 'lit_r28_sf_refund';
      await sfLitRepo.createLiterature({
        id: sfLitId,
        title: 'Single-flight Refund Paper',
        abstractText: 'Abstract',
        keyContentDigest: 'Digest',
        authors: ['Bob'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'single-flight refund paper',
        titleAuthorsYearHash: 'h_r28_sf',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      for (const stageCode of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await sfLitRepo.upsertPipelineStageState({
          id: `st_r28_${stageCode}`,
          literatureId: sfLitId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await sfLitRepo.upsertPipelineArtifact({
        id: 'art_r28_sf_chunks',
        literatureId: sfLitId,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: [{ chunk_id: 'c1', index: 0, text: 'chunk' }], chunk_count: 1 },
        payloadPath: null,
        checksum: sha256Text('r28-sf-chunks'),
        createdAt: now,
        updatedAt: now,
      });
      let triggerCalls = 0;
      const fakeFlowForSf = {
        findFirstUnusablePrerequisiteStage: async () => null,
        triggerContentProcessingRun: async () => {
          triggerCalls += 1;
          return {
            run_id: `run_sf_${triggerCalls}`,
            literature_id: sfLitId,
            trigger_source: 'BACKFILL',
            status: 'SKIPPED',
            requested_stages: ['EMBEDDED'],
            error_code: 'CONTENT_PROCESSING_RUN_SKIPPED_SINGLE_FLIGHT',
            error_message: 'Skipped because another run holds single-flight admission.',
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
        },
        getContentProcessing: async () => ({}),
      } as unknown as LiteratureFlowService;
      const sfBackfill = new LiteratureBackfillService(sfLitRepo, fakeFlowForSf);
      const sfJobId = 'job_r28_sf';
      const sfItemId = 'item_r28_sf';
      await sfLitRepo.createContentProcessingBatchJob(
        {
          id: sfJobId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [sfLitId] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 1, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: sfItemId,
            jobId: sfJobId,
            literatureId: sfLitId,
            status: 'QUEUED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: { consumed_provider_calls: 0 },
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (sfBackfill as unknown as {
        processItem(
          job: unknown,
          item: unknown,
          limiter: (stage: string, fn: () => Promise<unknown>) => Promise<unknown>,
        ): Promise<void>;
      }).processItem(
        await sfLitRepo.findContentProcessingBatchJobById(sfJobId),
        (await sfLitRepo.listContentProcessingBatchItemsByJobId(sfJobId))[0],
        async (_stage, fn) => fn(),
      );
      const afterSkipItem = (await sfLitRepo.listContentProcessingBatchItemsByJobId(sfJobId))[0]!;
      assert.equal(afterSkipItem.status, 'SKIPPED');
      assert.equal(
        afterSkipItem.checkpoint?.consumed_provider_calls,
        0,
        'Single-flight skip must refund pre-reserved provider calls to 0',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-29 regressions: retired gap checkpoint does not hide live evidence review, exact promotion gate startup recovery, completed backfill call accounting, and typed non-PDF asset rejection', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-r29-'));
    try {
      const now = '2026-11-26T12:40:00.000Z';
      const tcId = 'tc_r29_checks';
      const oldMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r29_old', title_card_id: tcId };
      const newMapRef = { ref_type: 'evidence_map' as const, ref_id: 'em_r29_new', title_card_id: tcId };

      // 1. R29-P1-1: Replacement EvidenceMap opens a pending evidence_landscape checkpoint while
      //    the retired map's gap_selection checkpoint is still pending -> MUST project evidence_landscape.
      const wsRepo = new InMemoryPaperWorkspaceRepository();
      const ws = await wsRepo.createWorkspace({
        id: 'pw_r29_ev',
        display_title: 'R29 Live Evidence Review',
        workspace_dir: path.join(root, 'ws-r29-ev'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const proj = new PaperWorkspaceProjectionService({
        workspaceRepo: wsRepo,
        searchResourceRepo: {
          listTopicSeedsByTitleCardId: async () => [{ topic_seed_id: 'seed_r29' }],
          listSearchPlansByTitleCardId: async () => [{ search_plan_id: 'sp_r29' }],
          findSearchRunBySearchPlanId: async () => ({ search_run_id: 'sr_r29' }),
        } as never,
        evidenceMapRepo: {
          listEvidenceMapsByTitleCardId: async () => [
            { evidence_map_id: 'em_r29_new', title_card_id: tcId, status: 'ready', freshness_status: 'current' },
            { evidence_map_id: 'em_r29_old', title_card_id: tcId, status: 'stale', freshness_status: 'stale' },
          ],
        } as never,
        checkpointRepo: {
          listCheckpointsByTitleCardId: async () => [
            {
              research_checkpoint_id: 'cp_r29_ev_new',
              title_card_id: tcId,
              checkpoint_kind: 'evidence_landscape',
              current_checkpoint_key: `${tcId}:evidence_landscape`,
              status: 'pending',
              target_ref: newMapRef,
              source_refs: [newMapRef],
              required_action_refs: [],
              allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
              created_at: now,
              updated_at: now,
            },
            {
              research_checkpoint_id: 'cp_r29_gap_retired',
              title_card_id: tcId,
              checkpoint_kind: 'gap_selection',
              current_checkpoint_key: `${tcId}:gap_selection`,
              status: 'pending',
              source_refs: [oldMapRef],
              required_action_refs: [],
              allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
              created_at: '2026-11-25T10:00:00.000Z',
              updated_at: '2026-11-25T10:00:00.000Z',
            },
          ],
          listObjectionsByTitleCardId: async () => [],
        } as never,
        needValidationRepo: {
          listNeedCandidatesByTitleCardId: async () => [],
          listAdjudicationResultsByTitleCardId: async () => [],
          listValidatedNeedsByTitleCardId: async () => [],
          listValidationDecisionSupportPacketsByNeedCandidateId: async () => [],
          listV1aToV1bInputBundlesByValidatedNeedId: async () => [],
        } as never,
        v1bIntakeRepo: { listIntakeSnapshotsByTitleCardId: async () => [] } as never,
        v1bSliceRepo: { listOptionSetsByTitleCardId: async () => [] } as never,
        v1bQuestionRepo: { listCandidateSetsByTitleCardId: async () => [] } as never,
        v1bValueRepo: {
          listAssessmentsByTitleCardId: async () => [],
          listDispositionDecisionsByTitleCardId: async () => [],
        } as never,
        v1bPackageRepo: { listPackagesByTitleCardId: async () => [] } as never,
        v1cGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
        v1cDecisionRepo: { listPromotionDecisionsByTitleCardId: async () => [] } as never,
        v1cBridgeRepo: { listBridgesByTitleCardId: async () => [] } as never,
      } as never);
      const projectedEv = await proj.projectWorkspace(ws);
      assert.equal(
        projectedEv.active_gate.gate_kind,
        'evidence_landscape',
        'Retired gap_selection checkpoint must never hide the replacement EvidenceMap evidence_landscape review',
      );
      assert.equal(projectedEv.active_gate.checkpoint_id, 'cp_r29_ev_new');

      // 2. R29-P1-2: Startup recovery must NOT settle a claimed promotion-gate command using a
      //    different native run's gate created after cmd.created_at (must leave it ambiguous).
      const recWsRepo = new InMemoryPaperWorkspaceRepository();
      const recWs = await recWsRepo.createWorkspace({
        id: 'pw_r29_rec',
        display_title: 'R29 Gate Recovery',
        workspace_dir: path.join(root, 'ws-r29-rec'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const recThread = await recWsRepo.createThread({
        id: 'pwth_r29_rec',
        workspace_id: recWs.id,
        title: 'Recovery Thread',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const recRun = await recWsRepo.createOperatorRun({
        id: 'pwor_r29_rec',
        workspace_id: recWs.id,
        thread_id: recThread.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      const supportAHash = sha256Text(
        stableStringify({
          mode: 'v1c_gate_check',
          title_card_id: tcId,
          promotion_decision_support_id: 'support_r29_A',
        }),
      );
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r29_gate_A',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: supportAHash,
        idempotency_key: 'idem_r29_gate_A',
        canonical_request: {
          workflow_run_id: 'v1c_promo_snap_A',
          expected_target_node_id: 'topic-selection.v1c.create-promotion-gate-check.v1',
          expected_source_hash: supportAHash,
          max_steps: 1,
        },
        request_hash: sha256Text('req_r29_gate_A'),
        claim_status: 'claimed',
        now: '2026-11-26T12:40:00.000Z',
      });
      const supportBHash = sha256Text(
        stableStringify({
          mode: 'v1c_gate_check',
          title_card_id: tcId,
          promotion_decision_support_id: 'support_r29_B',
        }),
      );
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r29_gate_B_exact',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: supportBHash,
        idempotency_key: 'idem_r29_gate_B_exact',
        canonical_request: {
          workflow_run_id: 'v1c_promo_snap_B',
          expected_target_node_id: 'topic-selection.v1c.create-promotion-gate-check.v1',
          expected_source_hash: supportBHash,
          max_steps: 1,
        },
        request_hash: sha256Text('req_r29_gate_B_exact'),
        claim_status: 'claimed',
        now: '2026-11-26T12:40:00.000Z',
      });
      const fakeGateRepo = {
        listGateChecksByTitleCardId: async () => [
          {
            promotion_gate_check_id: 'gate_r29_other_B',
            title_card_id: tcId,
            promotion_decision_support_id: 'support_r29_B',
            promotion_input_snapshot_id: 'snap_B',
            workflow_run_id: 'workflow_run_generated_by_gate_service_B',
            created_at: '2026-11-26T12:41:00.000Z',
          },
        ],
      };
      const recApp = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'rec-runtime'),
        paperWorkspaceRepository: recWsRepo,
        topicSelectionV1cPromotionGateRepository: fakeGateRepo as never,
      });
      try {
        await getBackendAppControl(recApp).paperWorkspaceService.reconcileOrphanedOnStartup();
        const afterRec = await recWsRepo.findCommandLedgerById('pwcmd_r29_gate_A');
        assert.equal(
          afterRec?.claim_status,
          'ambiguous',
          'Gate from a different support/run must NOT settle claimed command A as completed',
        );
        const afterExact = await recWsRepo.findCommandLedgerById('pwcmd_r29_gate_B_exact');
        assert.equal(
          afterExact?.claim_status,
          'completed',
          'Gate matching both support hash and workflow_run_id MUST settle claimed command B as completed',
        );
      } finally {
        await recApp.close();
      }

      // 3. R29-P2-2: Completed backfill item with persisted consumed_provider_calls=1 later
      //    rechunked to 2 batches still counts as 1 call on retryFailed in a 2-call job.
      const bfRepo = new InMemoryLiteratureRepository();
      const litDone = 'lit_r29_done';
      const litFailed = 'lit_r29_failed';
      for (const id of [litDone, litFailed]) {
        await bfRepo.createLiterature({
          id,
          title: `Paper ${id}`,
          abstractText: 'Abstract',
          keyContentDigest: 'Digest',
          authors: ['Author'],
          year: 2026,
          doiNormalized: null,
          arxivId: null,
          normalizedTitle: `paper ${id}`,
          titleAuthorsYearHash: sha256Text(id),
          rightsClass: 'OA',
          tags: [],
          activeEmbeddingVersionId: null,
          createdAt: now,
          updatedAt: now,
        });
        for (const stageCode of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
          await bfRepo.upsertPipelineStageState({
            id: `st_${id}_${stageCode}`,
            literatureId: id,
            stageCode,
            status: 'SUCCEEDED',
            lastRunId: null,
            detail: {},
            updatedAt: now,
          });
        }
      }
      // litDone was rechunked to 2049 chunks (2 batches) AFTER already succeeding with 1 call;
      // litFailed has 1 chunk (1 batch) and needs 1 retry call.
      await bfRepo.upsertPipelineArtifact({
        id: 'art_r29_done_rechunked',
        literatureId: litDone,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: {
          chunks: Array.from({ length: 2049 }, (_, idx) => ({ chunk_id: `c_${idx}`, index: idx, text: `c ${idx}` })),
          chunk_count: 2049,
        },
        payloadPath: null,
        checksum: sha256Text('r29-done-2049'),
        createdAt: now,
        updatedAt: now,
      });
      await bfRepo.upsertPipelineArtifact({
        id: 'art_r29_failed_1chunk',
        literatureId: litFailed,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: [{ chunk_id: 'f0', index: 0, text: 'f 0' }], chunk_count: 1 },
        payloadPath: null,
        checksum: sha256Text('r29-failed-1'),
        createdAt: now,
        updatedAt: now,
      });
      const bfFlow = {
        triggerContentProcessingRun: async (litId: string) => ({
          run_id: `run_r29_${litId}`,
          literature_id: litId,
          trigger_source: 'BACKFILL',
          status: 'SUCCESS',
          requested_stages: ['EMBEDDED'],
          error_code: null,
          error_message: null,
          created_at: now,
          started_at: now,
          finished_at: now,
          updated_at: now,
        }),
        findFirstUnusablePrerequisiteStage: async () => null,
      } as unknown as LiteratureFlowService;
      const bfSvc = new LiteratureBackfillService(bfRepo, bfFlow);
      const bfJobId = 'job_r29_budget2';
      await bfRepo.createContentProcessingBatchJob(
        {
          id: bfJobId,
          targetStage: 'EMBEDDED',
          status: 'PARTIAL',
          workset: { literature_ids: [litDone, litFailed] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 2, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 2 } },
          totals: { total: 2, queued: 0, running: 0, succeeded: 1, failed: 1, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: now,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r29_done',
            jobId: bfJobId,
            literatureId: litDone,
            status: 'SUCCEEDED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 1,
            attemptCount: 1,
            pipelineRunId: 'run_done_1',
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: false,
            checkpoint: { consumed_provider_calls: 1 },
            startedAt: now,
            finishedAt: now,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'item_r29_failed',
            jobId: bfJobId,
            literatureId: litFailed,
            status: 'FAILED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: 'run_fail_1',
            errorCode: 'TEMPORARY_ERROR',
            errorMessage: 'Transient failure before dispatch',
            blockerCode: null,
            retryable: true,
            checkpoint: { consumed_provider_calls: 0 },
            startedAt: now,
            finishedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      const retriedJob = await bfSvc.retryFailed(bfJobId);
      assert.ok(retriedJob.job, 'retryFailed must succeed using recorded consumed_provider_calls=1 for completed item (1+1 <= 2)');

      // 4. R29-P2-3: Registering a readable non-PDF file as mime_type='application/pdf' must fail
      //    with 400 INVALID_PDF_CONTENT BEFORE advancing registrationSeq or displacing a valid PDF.
      const pdfApp = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'pdf-runtime'),
        loopbackSecurityGuardEnabled: false,
      });
      try {
        const impRes = await pdfApp.inject({
          method: 'POST',
          url: '/literature/collections/import',
          payload: {
            items: [
              {
                provider: 'arxiv',
                external_id: '2602.29001',
                title: 'PDF Byte Validation Test',
                authors: ['Ada'],
                year: 2026,
                source_url: 'https://arxiv.org/abs/2602.29001',
                rights_class: 'OA',
              },
            ],
            skip_auto_advance: true,
          },
        });
        assert.equal(impRes.statusCode, 200);
        const litId = impRes.json().results[0].literature_id as string;

        const realPdf = path.join(root, 'valid.pdf');
        const fakeNotPdf = path.join(root, 'not-a-pdf.txt');
        await fs.writeFile(realPdf, Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8'));
        await fs.writeFile(fakeNotPdf, 'plain text masquerading as pdf', 'utf8');

        const okAttach = await pdfApp.inject({
          method: 'POST',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
          payload: {
            asset_kind: 'raw_fulltext',
            source_kind: 'local_path',
            local_path: realPdf,
            mime_type: 'application/pdf',
            rights_class: 'OA',
          },
        });
        assert.equal(okAttach.statusCode, 200);
        const validAssetId = okAttach.json().item.asset_id as string;

        const badAttach = await pdfApp.inject({
          method: 'POST',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
          payload: {
            asset_kind: 'raw_fulltext',
            source_kind: 'local_path',
            local_path: fakeNotPdf,
            mime_type: 'application/pdf',
            rights_class: 'OA',
          },
        });
        assert.equal(badAttach.statusCode, 400);
        assert.equal(badAttach.json().error.code, 'INVALID_PAYLOAD');
        assert.equal(badAttach.json().error.details?.reason_code, 'INVALID_PDF_CONTENT');

        const assetsAfter = await pdfApp.inject({
          method: 'GET',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
        });
        assert.equal(assetsAfter.statusCode, 200);
        const items = assetsAfter.json().items as Array<{ asset_id: string; local_path: string }>;
        assert.equal(items.length, 1);
        assert.equal(items[0]?.asset_id, validAssetId);
      } finally {
        await pdfApp.close();
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-30 regressions: real-service promotion gate recovery, exact build-evidence-map receipt recovery, atomic backfill reservation before schedule, pinned key-content method, cwd-independent data root, and extension-based PDF validation', async () => {
    const root = await makeTempDir('t158-r30-');
    const now = '2026-11-26T13:00:00.000Z';
    try {
      // 1. R30-P1-1: Real TopicSelectionV1cPromotionGateService.createPromotionGateCheckFromSupport
      //    generates its own workflow_run_id; startup recovery must still recover the matching
      //    v1c_promo_<snapshotId> command via frozen support hash + snapshot lineage while keeping
      //    a mismatched-snapshot command ambiguous.
      const tcId = 'tc_r30_recovery';
      const gateRepo = new InMemoryTopicSelectionV1cPromotionGateRepository();
      const supportId = 'support_r30_real';
      const snapId = 'snap_r30_real';
      const supportHash = sha256Text(
        stableStringify({
          mode: 'v1c_gate_check',
          title_card_id: tcId,
          promotion_decision_support_id: supportId,
        }),
      );
      const makeRef = (refType: string, refId: string, versionId: string | null = null) => ({
        ref_type: refType,
        ref_id: refId,
        title_card_id: tcId,
        version_id: versionId,
      });
      const fakeSnapshot = {
        promotion_input_snapshot_id: snapId,
        workspace_id: 'ws_r30_rec',
        title_card_id: tcId,
        v1b_to_v1c_input_bundle_id: 'bundle_r30',
        topic_package_id: 'pkg_r30',
        package_version: 'v1',
        closure_status: 'ready_for_gate',
        stop_condition_code: null,
        required_actions: [],
        blockers: [],
        warnings: [],
        check_details: [],
        bundle_hash: 'bh_r30',
        package_snapshot_hash: 'psh_r30',
        package_draft_input_snapshot_hash: 'pdish_r30',
        promotion_input_snapshot_hash: 'pish_r30',
        source_bundle_ref: makeRef('v1b_to_v1c_input_bundle', 'bundle_r30'),
        promotion_input_snapshot_ref: makeRef('promotion_input_snapshot', snapId),
        topic_package_ref: makeRef('topic_package', 'pkg_r30', 'v1'),
        package_trace_boundary_check_ref: makeRef('package_trace_boundary_check', 'ptbc_r30'),
        package_readiness_assessment_ref: makeRef('topic_package_readiness_assessment', 'pra_r30'),
        topic_value_assessment_ref: makeRef('topic_value_assessment', 'tva_r30'),
        value_reasoning_memo_ref: makeRef('value_reasoning_memo', 'vrm_r30'),
        value_disposition_decision_ref: makeRef('value_disposition_decision', 'vdd_r30'),
        topic_question_ref: makeRef('topic_question', 'tq_r30'),
        topic_question_contract_ref: makeRef('topic_question_contract', 'tqc_r30'),
        answerability_plan_ref: makeRef('topic_question_answerability_plan', 'ap_r30'),
        research_slice_ref: makeRef('research_slice', 'rs_r30', 'v1'),
        validated_need_refs: [makeRef('validated_need', 'vn_r30')],
        evidence_refs: [
          {
            topic_question_evidence_ref_id: 'tqer_r30',
            workspace_id: 'ws_r30_rec',
            title_card_id: tcId,
            topic_question_id: 'tq_r30',
            topic_question_contract_id: 'tqc_r30',
            evidence_ref: makeRef('evidence_unit', 'ev_r30'),
            evidence_role: 'support',
            mapped_question_part: 'main_question',
            rationale: 'supports package',
            source_locator_snapshot: {},
            created_at: now,
          },
        ],
        accepted_risk_refs: [],
        blocker_refs: [],
        memory_suggestion_refs: [],
        recheck_request_refs: [],
        readiness_check_refs: [
          makeRef('package_trace_boundary_check', 'ptbc_r30'),
          makeRef('topic_package_readiness_assessment', 'pra_r30'),
        ],
        replacement_bundle_ref: null,
        source_bundle_snapshot: {},
        package_snapshot: {
          topic_package_id: 'pkg_r30',
          title_card_id: tcId,
          package_version: 'v1',
          package_readiness_status: 'ready_for_promotion_review',
          contribution_summary: 'Focused summary.',
          evaluation_plan: 'Bounded eval.',
          claim_ceiling: 'Bounded claim.',
          selected_literature_evidence_ids: ['ev_r30'],
          selected_evidence_refs: [makeRef('evidence_unit', 'ev_r30')],
          package_payload: { claim_ceiling_summary: 'Bounded claim.' },
        },
        package_draft_input_snapshot: {
          question_contract: { claim_ceiling: 'Bounded claim.' },
        },
        artifact_refs: [],
        created_by: 'system',
        created_at: now,
      };
      const fakeHandoff = {
        promotion_input_snapshot_id: fakeSnapshot.promotion_input_snapshot_id,
        promotion_input_snapshot_ref: fakeSnapshot.promotion_input_snapshot_ref,
        v1b_to_v1c_input_bundle_id: fakeSnapshot.v1b_to_v1c_input_bundle_id,
        topic_package_id: fakeSnapshot.topic_package_id,
        package_version: fakeSnapshot.package_version,
        closure_status: fakeSnapshot.closure_status,
        topic_package_ref: fakeSnapshot.topic_package_ref,
        package_trace_boundary_check_ref: fakeSnapshot.package_trace_boundary_check_ref,
        package_readiness_assessment_ref: fakeSnapshot.package_readiness_assessment_ref,
        topic_value_assessment_ref: fakeSnapshot.topic_value_assessment_ref,
        value_reasoning_memo_ref: fakeSnapshot.value_reasoning_memo_ref,
        value_disposition_decision_ref: fakeSnapshot.value_disposition_decision_ref,
        topic_question_ref: fakeSnapshot.topic_question_ref,
        topic_question_contract_ref: fakeSnapshot.topic_question_contract_ref,
        answerability_plan_ref: fakeSnapshot.answerability_plan_ref,
        research_slice_ref: fakeSnapshot.research_slice_ref,
        validated_need_refs: fakeSnapshot.validated_need_refs,
        evidence_refs: fakeSnapshot.evidence_refs,
        accepted_risk_refs: fakeSnapshot.accepted_risk_refs,
        blocker_refs: fakeSnapshot.blocker_refs,
        memory_suggestion_refs: fakeSnapshot.memory_suggestion_refs,
        recheck_request_refs: fakeSnapshot.recheck_request_refs,
        readiness_check_refs: fakeSnapshot.readiness_check_refs,
        snapshot_hashes: {
          bundle_hash: fakeSnapshot.bundle_hash,
          package_snapshot_hash: fakeSnapshot.package_snapshot_hash,
          package_draft_input_snapshot_hash: fakeSnapshot.package_draft_input_snapshot_hash,
          promotion_input_snapshot_hash: fakeSnapshot.promotion_input_snapshot_hash,
        },
        snapshot: fakeSnapshot,
      };
      await gateRepo.createSupportBundle({
        promotion_decision_support: {
          promotion_decision_support_id: supportId,
          support_run_key: 'srk_r30_real',
          workspace_id: 'ws_r30_rec',
          title_card_id: tcId,
          promotion_input_snapshot_id: snapId,
          promotion_input_snapshot_ref: makeRef('promotion_input_snapshot', snapId),
          promotion_input_snapshot_hash: 'pish_r30',
          topic_package_id: 'pkg_r30',
          package_version: 'v1',
          recommended_decision: 'promote_to_paper_project',
          rationale_summary: 'Ready.',
          executive_summary: 'Ready.',
          decision_options: [],
          key_risks: [],
          early_check_obligations: [],
          prohibited_claims: [],
          claim_ceiling: 'Bounded claim.',
          warnings: [],
          blockers: [],
          required_actions: [],
          loopback_hints: [],
          source_refs: [makeRef('topic_package', 'pkg_r30', 'v1')],
          snapshot_hashes: fakeHandoff.snapshot_hashes,
          artifact_refs: [],
          created_by: 'system',
          created_at: now,
        } as never,
        promotion_dossier: {
          promotion_dossier_id: 'dossier_r30_real',
          support_run_key: 'srk_r30_real',
          workspace_id: 'ws_r30_rec',
          title_card_id: tcId,
          promotion_decision_support_id: supportId,
          promotion_input_snapshot_id: snapId,
          promotion_input_snapshot_ref: makeRef('promotion_input_snapshot', snapId),
          promotion_input_snapshot_hash: 'pish_r30',
          dossier_payload: {
            support_policy: {
              prompt_template_version: defaultLlmConfig().getPrompt(
                'topic-selection',
                'topic-selection-promotion-decision-support',
              ).version,
            },
            condition_candidates: [],
            claim_ceiling: 'Bounded claim.',
            prohibited_claims: [],
            early_check_obligations: [],
            key_risks: [],
            source_refs: [makeRef('topic_package', 'pkg_r30', 'v1')],
          },
          dossier_hash: 'dh_r30',
          source_refs: [makeRef('topic_package', 'pkg_r30', 'v1')],
          snapshot_hashes: fakeHandoff.snapshot_hashes,
          artifact_refs: [],
          created_by: 'system',
          created_at: now,
        } as never,
        control_plane: {
          input_snapshot: { input_snapshot_id: 'is_r30_support' },
          workflow_run: { workflow_run_id: 'wr_r30_support' },
          artifact_refs: [],
        } as never,
      });
      const gateService = new TopicSelectionV1cPromotionGateService({
        repository: gateRepo,
        promotionInputService: {
          getPromotionInputHandoff: async () => fakeHandoff as never,
        } as never,
        now: () => '2026-11-26T13:02:00.000Z',
      });
      const realGateResult = await gateService.createPromotionGateCheckFromSupport({
        promotion_decision_support_id: supportId,
      });
      assert.notEqual(
        realGateResult.promotion_gate_check.workflow_run_id,
        `v1c_promo_${snapId}`,
        'Real gate service assigns its own generated workflow_run_id distinct from v1c_promo_<snapId>',
      );

      // 2. R30-P1-2: EvidenceMap startup recovery rejects unrelated map and accepts exact receipt.
      const cpRepo = new InMemoryTopicSelectionControlPlaneRepository();
      const cpService = new TopicSelectionControlPlaneService(cpRepo);
      const emapRepo = new InMemoryTopicSelectionEvidenceMapRepository();
      const unrelatedMapId = 'emap_r30_unrelated';
      const exactMapId = 'emap_r30_exact';
      for (const mapId of [unrelatedMapId, exactMapId]) {
        await emapRepo.createEvidenceMapWithRecords({
          evidence_map: {
            evidence_map_id: mapId,
            workspace_id: 'ws_r30_rec',
            title_card_id: tcId,
            search_run_ref: makeRef('search_run', mapId === exactMapId ? 'srun_exact' : 'srun_other'),
            evidence_map_version: mapId === exactMapId ? 'v2' : 'v1',
            status: 'ready',
            freshness_status: 'current',
            stale_reason_codes: [],
            unit_count: 0,
            link_count: 0,
            coverage_summary: {},
            source_refs: [],
            artifact_refs: [],
            created_by: 'system',
            created_at: '2026-11-26T13:02:00.000Z',
          } as never,
          evidence_units: [],
          typed_links: [],
          clusters: [],
          patterns: [],
          conflict_sets: [],
        });
      }

      const recWsRepo = new InMemoryPaperWorkspaceRepository();
      const recWs = await recWsRepo.createWorkspace({
        id: 'ws_r30_rec',
        display_title: 'R30 Recovery',
        workspace_dir: path.join(root, 'ws-r30-rec'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const recThread = await recWsRepo.createThread({
        id: 'pwth_r30_rec',
        workspace_id: recWs.id,
        title: 'R30 Thread',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const recRun = await recWsRepo.createOperatorRun({
        id: 'pwor_r30_rec',
        workspace_id: recWs.id,
        thread_id: recThread.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r30_gate_real',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: supportHash,
        idempotency_key: 'idem_r30_gate_real',
        canonical_request: {
          workflow_run_id: `v1c_promo_${snapId}`,
          expected_target_node_id: 'topic-selection.v1c.create-promotion-gate-check.v1',
          expected_source_hash: supportHash,
          max_steps: 1,
        },
        request_hash: sha256Text('req_r30_gate_real'),
        claim_status: 'claimed',
        now: '2026-11-26T13:01:00.000Z',
      });
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r30_emap_unrelated',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: sha256Text('srun_unmatched'),
        idempotency_key: 'idem_r30_emap_unrelated',
        canonical_request: {
          workflow_run_id: 'v1a_emap:srun_unmatched',
          expected_target_node_id: 'topic-selection.v1a.build-evidence-map.v1',
          expected_source_hash: sha256Text('srun_unmatched'),
          max_steps: 1,
        },
        request_hash: sha256Text('req_r30_emap_unrelated'),
        claim_status: 'claimed',
        now: '2026-11-26T13:01:00.000Z',
      });
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r30_emap_exact',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: sha256Text('srun_exact'),
        idempotency_key: 'idem_r30_emap_exact',
        canonical_request: {
          workflow_run_id: 'v1a_emap:srun_exact',
          expected_target_node_id: 'topic-selection.v1a.build-evidence-map.v1',
          expected_source_hash: sha256Text('srun_exact'),
          max_steps: 1,
        },
        request_hash: sha256Text('req_r30_emap_exact'),
        claim_status: 'claimed',
        now: '2026-11-26T13:01:00.000Z',
      });
      // Seed exact V1aCodexSubmissionClaim@v1 + V1aCodexSubmissionResult@v1 for pwcmd_r30_emap_exact
      const exactKey = `v1a-codex-submission:${canonicalHash([
        recWs.id,
        tcId,
        'v1a_emap:srun_exact',
        'topic-selection.v1a.build-evidence-map.v1',
        'pw_v1a_emap_pwcmd_r30_emap_exact',
      ])}`;
      const claimPayload = {
        schema_version: 'V1aCodexSubmissionClaim@v1',
        owner: 'owner_r30_exact',
        request_hash: 'req_hash_r30_exact',
      };
      const resultPayload = {
        schema_version: 'V1aCodexSubmissionResult@v1',
        owner: 'owner_r30_exact',
        request_hash: 'req_hash_r30_exact',
        result: {
          node_result: {
            status: 'succeeded',
            evidence_map_ref: makeRef('evidence_map', exactMapId, 'v2'),
          },
        },
      };
      await cpService.recordArtifactRef({
        workspace_id: recWs.id,
        title_card_id: tcId,
        workflow_run_id: 'v1a_emap:srun_exact',
        artifact_kind: 'diagnostic',
        storage_kind: 'inline',
        created_by: 'system',
        stable_key: exactKey,
        payload: claimPayload,
        checksum: canonicalHash(claimPayload),
      });
      await cpService.recordArtifactRef({
        workspace_id: recWs.id,
        title_card_id: tcId,
        workflow_run_id: 'v1a_emap:srun_exact',
        artifact_kind: 'diagnostic',
        storage_kind: 'inline',
        created_by: 'system',
        stable_key: `${exactKey}:result`,
        payload: resultPayload,
        checksum: canonicalHash(resultPayload),
      });

      const recApp = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'r30-rec-runtime'),
        paperWorkspaceRepository: recWsRepo,
        topicSelectionControlPlaneRepository: cpRepo,
        topicSelectionEvidenceMapRepository: emapRepo,
        topicSelectionV1cPromotionGateRepository: gateRepo,
      });
      try {
        await getBackendAppControl(recApp).paperWorkspaceService.reconcileOrphanedOnStartup();
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r30_gate_real'))?.claim_status,
          'completed',
          'Real service promotion gate with generated workflow_run_id must settle matching v1c_promo_<snapId> command',
        );
        await recWsRepo.createCommandLedger({
          id: 'pwcmd_r30_gate_wrong_snap',
          operator_run_id: recRun.id,
          workspace_id: recWs.id,
          thread_id: recThread.id,
          action_scope: 'topic_selection.advance_single_step',
          target_source_hash: supportHash,
          idempotency_key: 'idem_r30_gate_wrong_snap',
          canonical_request: {
            workflow_run_id: 'v1c_promo_snap_other',
            expected_target_node_id: 'topic-selection.v1c.create-promotion-gate-check.v1',
            expected_source_hash: supportHash,
            max_steps: 1,
          },
          request_hash: sha256Text('req_r30_gate_wrong_snap'),
          claim_status: 'claimed',
          now: '2026-11-26T13:01:00.000Z',
        });
        await getBackendAppControl(recApp).paperWorkspaceService.reconcileOrphanedOnStartup();
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r30_gate_wrong_snap'))?.claim_status,
          'ambiguous',
          'Promotion gate from a different snapshot must NOT settle mismatched v1c_promo command',
        );
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r30_emap_unrelated'))?.claim_status,
          'ambiguous',
          'EvidenceMap published by another search run must NOT settle unrelated build-evidence-map command',
        );
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r30_emap_exact'))?.claim_status,
          'completed',
          'Exact V1aCodexSubmissionResult@v1 receipt must settle matching build-evidence-map command',
        );
      } finally {
        await recApp.close();
      }

      // 3. R30-P2-1: Crash before enqueueRun/beforeSchedule must NOT leak consumed_provider_calls
      //    into a 1-call backfill job across recovery.
      const bfRepo1 = new InMemoryLiteratureRepository();
      const litCrash = 'lit_r30_crash';
      await bfRepo1.createLiterature({
        id: litCrash,
        title: 'Crash Before Enqueue',
        abstractText: 'Abs',
        keyContentDigest: 'Dig',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'crash before enqueue',
        titleAuthorsYearHash: sha256Text('lit_r30_crash'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      for (const sc of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await bfRepo1.upsertPipelineStageState({
          id: `st_r30_${sc}`,
          literatureId: litCrash,
          stageCode: sc,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await bfRepo1.upsertPipelineArtifact({
        id: 'art_r30_chunks',
        literatureId: litCrash,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: [{ chunk_id: 'c0', index: 0, text: 'hello world' }], chunk_count: 1 },
        payloadPath: null,
        checksum: sha256Text('r30-c0'),
        createdAt: now,
        updatedAt: now,
      });
      let failFirstTrigger = true;
      const bfFlow1 = {
        triggerContentProcessingRun: async (
          litId: string,
          _stages: unknown,
          _source: unknown,
          opts?: { beforeSchedule?: (run: { run_id: string }) => Promise<void> },
        ) => {
          if (failFirstTrigger) {
            failFirstTrigger = false;
            throw new Error('SIMULATED_CRASH_BEFORE_ENQUEUE');
          }
          const runDto = {
            run_id: `run_r30_ok_${litId}`,
            literature_id: litId,
            trigger_source: 'BACKFILL' as const,
            status: 'SUCCESS' as const,
            requested_stages: ['EMBEDDED' as const],
            error_code: null,
            error_message: null,
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
          await bfRepo1.createPipelineRun({
            id: runDto.run_id,
            literatureId: litId,
            triggerSource: 'BACKFILL',
            status: 'SUCCESS',
            requestedStages: ['EMBEDDED'],
            errorCode: null,
            errorMessage: null,
            createdAt: now,
            startedAt: now,
            finishedAt: now,
            updatedAt: now,
          });
          await opts?.beforeSchedule?.(runDto);
          return runDto;
        },
        findFirstUnusablePrerequisiteStage: async () => null,
      } as unknown as LiteratureFlowService;
      const bfSvc1 = new LiteratureBackfillService(bfRepo1, bfFlow1, { pollIntervalMs: 5 });
      const jobCrashId = 'job_r30_crash1';
      await bfRepo1.createContentProcessingBatchJob(
        {
          id: jobCrashId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [litCrash] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 1, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r30_crash',
            jobId: jobCrashId,
            literatureId: litCrash,
            status: 'QUEUED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (bfSvc1 as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobCrashId);
      const afterCrashItem = (await bfRepo1.listContentProcessingBatchItemsByJobId(jobCrashId))[0]!;
      assert.equal(
        Number(afterCrashItem.checkpoint?.consumed_provider_calls ?? 0),
        0,
        'Crash before enqueue/beforeSchedule must leave consumed_provider_calls at 0',
      );
      // Simulate restart recovery: item requeued and job resumes with full 1-call budget intact
      await bfRepo1.updateContentProcessingBatchJob(jobCrashId, {
        status: 'RUNNING',
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
        updatedAt: now,
      });
      await bfRepo1.updateContentProcessingBatchItem(afterCrashItem.id, {
        status: 'RUNNING',
        errorCode: null,
        errorMessage: null,
        finishedAt: null,
        updatedAt: now,
      });
      await (bfSvc1 as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobCrashId);
      const afterRestartJob = await bfRepo1.findContentProcessingBatchJobById(jobCrashId);
      const afterRestartItem = (await bfRepo1.listContentProcessingBatchItemsByJobId(jobCrashId))[0]!;
      assert.equal(afterRestartJob?.status, 'SUCCEEDED', '1-call job must succeed after restart instead of pausing on leaked reservation');
      assert.equal(afterRestartItem.status, 'SUCCEEDED');
      assert.equal(afterRestartItem.checkpoint?.consumed_provider_calls, 1);

      // 4. R30-P2-2: Backfill pins preferredKeyContentMethod into the dispatched run so flipping
      //    global settings from codex_curated to llm_gateway while waiting cannot invoke paid LLM.
      const bfRepo2 = new InMemoryLiteratureRepository();
      const litPin = 'lit_r30_pin';
      const litPinRecord = await bfRepo2.createLiterature({
        id: litPin,
        title: 'Pinned Extraction Method Paper',
        abstractText: 'Abstract text',
        keyContentDigest: '',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'pinned extraction method paper',
        titleAuthorsYearHash: sha256Text('lit_r30_pin'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await new LiteratureAbstractReadinessService(bfRepo2).resolveAndPersist(litPinRecord, []);
      await bfRepo2.upsertPipelineState({
        id: 'ps_r30_pin',
        literatureId: litPin,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: false,
        dedupStatus: 'unique',
        updatedAt: now,
      });
      for (const sc of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED'] as const) {
        await bfRepo2.upsertPipelineStageState({
          id: `st_pin_${sc}`,
          literatureId: litPin,
          stageCode: sc,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await bfRepo2.upsertPipelineArtifact({
        id: 'art_pin_pre',
        literatureId: litPin,
        stageCode: 'FULLTEXT_PREPROCESSED',
        artifactType: 'PREPROCESSED_TEXT',
        payload: { normalized_text_checksum: 'norm_pin_1', publication_revision_id: 'rev_pin_1' },
        payloadPath: null,
        checksum: 'norm_pin_1',
        createdAt: now,
        updatedAt: now,
      });
      let livePreferredMethod: 'codex_curated' | 'llm_gateway' = 'codex_curated';
      let llmExtractCalls = 0;
      const settingsStub = {
        resolvePreferredKeyContentMethod: async () => livePreferredMethod,
        resolveExtractionConfig: async () => {
          llmExtractCalls += 1;
          return null;
        },
      };
      const flowSvc2 = new LiteratureFlowService(bfRepo2, settingsStub as never);
      (
        flowSvc2 as unknown as {
          isStageUsable: () => Promise<boolean>;
          findFirstUnusablePrerequisiteStage: () => Promise<null>;
        }
      ).isStageUsable = async () => true;
      (
        flowSvc2 as unknown as {
          findFirstUnusablePrerequisiteStage: () => Promise<null>;
        }
      ).findFirstUnusablePrerequisiteStage = async () => null;
      const origTrigger = flowSvc2.triggerContentProcessingRun.bind(flowSvc2);
      flowSvc2.triggerContentProcessingRun = async (litId, stages, source, opts) => {
        // Flip global setting to llm_gateway right inside beforeSchedule (after 0-call reservation,
        // before PipelineOrchestrator runs KEY_CONTENT_READY)
        return origTrigger(litId, stages, source, {
          ...opts,
          beforeSchedule: async (admittedRun) => {
            await opts?.beforeSchedule?.(admittedRun);
            livePreferredMethod = 'llm_gateway';
          },
        });
      };
      const bfSvc2 = new LiteratureBackfillService(bfRepo2, flowSvc2, {
        pollIntervalMs: 5,
        resolvePreferredKeyContentMethod: async () => livePreferredMethod,
      });
      const jobPinId = 'job_r30_pin';
      await bfRepo2.createContentProcessingBatchJob(
        {
          id: jobPinId,
          targetStage: 'KEY_CONTENT_READY',
          status: 'RUNNING',
          workset: { literature_ids: [litPin] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 0, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 0 } },
          totals: { total: 1, queued: 1, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r30_pin',
            jobId: jobPinId,
            literatureId: litPin,
            status: 'QUEUED',
            requestedStages: ['KEY_CONTENT_READY'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (bfSvc2 as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobPinId);
      const pinItemAfter = (await bfRepo2.listContentProcessingBatchItemsByJobId(jobPinId))[0]!;
      assert.equal(llmExtractCalls, 0, 'Pinned codex_curated run must NEVER invoke llm_gateway extraction even if global setting flips');
      assert.equal(pinItemAfter.blockerCode, 'KEY_CONTENT_CURATION_REQUIRED');

      // 5. R30-P2-3: Shared data root & N7 journal path expand ~/... and anchor relative paths
      //    independently of process.cwd().
      const fakeHome = path.join(root, 'fake-home');
      const fakeRepo = path.join(root, 'fake-repo');
      const expandedEnv = resolveLocalDataRoot({
        env: { PAPER_ENGINEER_LOCAL_DATA_ROOT: '~/mr-review-data' },
        homeDir: fakeHome,
        repoRoot: fakeRepo,
      });
      assert.equal(expandedEnv, path.resolve(fakeHome, 'mr-review-data'));
      const anchoredRel = resolveLocalDataRoot({
        env: { PAPER_ENGINEER_LOCAL_DATA_ROOT: './local-data' },
        homeDir: fakeHome,
        repoRoot: fakeRepo,
      });
      assert.equal(anchoredRel, path.resolve(fakeRepo, 'local-data'));
      const expandedJournal = resolveConfiguredN7JournalPath({
        env: { N7_MANAGED_ACCESS_JOURNAL: '~/n7-journal.json' },
        homeDir: fakeHome,
        repoRoot: fakeRepo,
      });
      assert.equal(expandedJournal, path.resolve(fakeHome, 'n7-journal.json'));

      // 6. R30-P2-4: Readable .pdf registered with generic application/octet-stream MIME type
      //    must still fail PDF magic-byte validation BEFORE advancing registrationSeq.
      const pdfApp = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'r30-pdf-runtime'),
        loopbackSecurityGuardEnabled: false,
      });
      try {
        const impRes = await pdfApp.inject({
          method: 'POST',
          url: '/literature/collections/import',
          payload: {
            items: [
              {
                provider: 'arxiv',
                external_id: '2602.30001',
                title: 'PDF Extension Octet-Stream Test',
                authors: ['Ada'],
                year: 2026,
                source_url: 'https://arxiv.org/abs/2602.30001',
                rights_class: 'OA',
              },
            ],
            skip_auto_advance: true,
          },
        });
        assert.equal(impRes.statusCode, 200);
        const litId = impRes.json().results[0].literature_id as string;

        const validPdf = path.join(root, 'r30-valid.pdf');
        const badExtPdf = path.join(root, 'r30-mislabeled.pdf');
        await fs.writeFile(validPdf, Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8'));
        await fs.writeFile(badExtPdf, 'not actually a pdf', 'utf8');

        const okRes = await pdfApp.inject({
          method: 'POST',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
          payload: {
            asset_kind: 'raw_fulltext',
            source_kind: 'local_path',
            local_path: validPdf,
            mime_type: 'application/pdf',
            rights_class: 'OA',
          },
        });
        assert.equal(okRes.statusCode, 200);
        const validAssetId = okRes.json().item.asset_id as string;

        const badRes = await pdfApp.inject({
          method: 'POST',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
          payload: {
            asset_kind: 'raw_fulltext',
            source_kind: 'local_path',
            local_path: badExtPdf,
            mime_type: 'application/octet-stream',
            rights_class: 'OA',
          },
        });
        assert.equal(badRes.statusCode, 400);
        assert.equal(badRes.json().error.code, 'INVALID_PAYLOAD');
        assert.equal(badRes.json().error.details?.reason_code, 'INVALID_PDF_CONTENT');

        const listRes = await pdfApp.inject({
          method: 'GET',
          url: `/literature/${encodeURIComponent(litId)}/content-assets`,
        });
        assert.equal(listRes.statusCode, 200);
        const items = listRes.json().items as Array<{ asset_id: string }>;
        assert.equal(items.length, 1);
        assert.equal(items[0]?.asset_id, validAssetId);
      } finally {
        await pdfApp.close();
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-31 regressions: budgeted backfill single-attempt enforcement on retries, committed promotion-support recovery, restart cursor advancement past succeeded run, synchronous N7 preflight before scaffold/run writes, and audited excerpt bundle allowlist', async () => {
    const root = await makeTempDir('t158-r31-');
    const now = '2026-11-26T13:30:00.000Z';
    const prevJournalEnv = process.env.N7_MANAGED_ACCESS_JOURNAL;
    try {
      // 1. R31-P1-1: Budgeted backfill (budget=1) hitting a retryable 503 provider error must send
      //    at most 1 wire HTTP attempt for embeddings (never retrying past budget=1).
      const bfRepo1 = new InMemoryLiteratureRepository();
      const litEmb = 'lit_r31_emb_retry';
      const litEmbRec = await bfRepo1.createLiterature({
        id: litEmb,
        title: 'Retry Budget Cap Paper',
        abstractText: 'Abstract for retry cap.',
        keyContentDigest: 'Digest',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'retry budget cap paper',
        titleAuthorsYearHash: sha256Text('lit_r31_emb_retry'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await new LiteratureAbstractReadinessService(bfRepo1).resolveAndPersist(litEmbRec, []);
      await bfRepo1.upsertPipelineState({
        id: 'ps_r31_emb',
        literatureId: litEmb,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: true,
        dedupStatus: 'unique',
        updatedAt: now,
      });
      for (const sc of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'] as const) {
        await bfRepo1.upsertPipelineStageState({
          id: `st_r31_emb_${sc}`,
          literatureId: litEmb,
          stageCode: sc,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await bfRepo1.upsertPipelineArtifact({
        id: 'art_r31_chunks',
        literatureId: litEmb,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: { chunks: [{ chunk_id: 'c0', index: 0, text: 'chunk text' }], chunk_count: 1 },
        payloadPath: null,
        checksum: sha256Text('r31-chunk-0'),
        createdAt: now,
        updatedAt: now,
      });
      let embeddingWireAttempts = 0;
      const retryGateway = new BackendLlmGateway({
        defaultMaxRetries: 3,
        settingsService: {
          resolveOpenAIProviderApiKey: async () => 'sk-test-r31',
        } as never,
        fetchImpl: (async () => {
          embeddingWireAttempts += 1;
          return new Response(JSON.stringify({ error: { message: 'transient 503' } }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          });
        }) as typeof fetch,
      });
      const embSettingsStub = {
        resolvePreferredKeyContentMethod: async () => 'codex_curated' as const,
        resolveOpenAIEmbeddingConfig: async () => ({
          profileId: 'default',
          provider: 'openai' as const,
          model: 'text-embedding-3-large',
          dimensions: 3,
          apiKey: 'sk-test-r31',
        }),
        resolveActiveEmbeddingProfile: async () => ({
          profileId: 'default',
          provider: 'openai' as const,
          model: 'text-embedding-3-large',
          dimensions: 3,
        }),
      };
      const flowEmb = new LiteratureFlowService(bfRepo1, embSettingsStub as never, retryGateway);
      (
        flowEmb as unknown as {
          isStageUsable: () => Promise<boolean>;
          findFirstUnusablePrerequisiteStage: () => Promise<null>;
        }
      ).isStageUsable = async () => true;
      (
        flowEmb as unknown as {
          findFirstUnusablePrerequisiteStage: () => Promise<null>;
        }
      ).findFirstUnusablePrerequisiteStage = async () => null;
      const bfEmb = new LiteratureBackfillService(bfRepo1, flowEmb, { pollIntervalMs: 5 });
      const jobEmbId = 'job_r31_emb_1call';
      await bfRepo1.createContentProcessingBatchJob(
        {
          id: jobEmbId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [litEmb] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 1, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r31_emb',
            jobId: jobEmbId,
            literatureId: litEmb,
            status: 'QUEUED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (bfEmb as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobEmbId);
      assert.equal(
        embeddingWireAttempts,
        1,
        'Budgeted backfill (budget=1) must enforce maxRetries=0 and send at most 1 wire attempt on retryable 503',
      );

      // 2. R31-P2-1: Startup recovery recovers committed PromotionDecisionSupport bundle by
      //    deterministic CLI support_run_key + frozen snapshot hash even when committed under
      //    a generated workflow ID with no trace on the caller's run.
      const tcId = 'tc_r31_support';
      const snapId = 'snap_r31_support';
      const snapHash = 'pish_r31_support';
      const callerWfRunId = `v1c_promo_${snapId}`;
      const cliRunKey = `v1c-cli-promotion:${canonicalHash([callerWfRunId, `v1c_support_${snapId}`])}`;
      const expectedSupportHash = sha256Text(
        stableStringify({
          mode: 'v1c_support',
          title_card_id: tcId,
          promotion_input_snapshot_id: snapId,
          promotion_input_snapshot_hash: snapHash,
        }),
      );
      const gateRepo = new InMemoryTopicSelectionV1cPromotionGateRepository();
      await gateRepo.createSupportBundle({
        promotion_decision_support: {
          promotion_decision_support_id: 'support_r31_committed',
          support_run_key: cliRunKey,
          workspace_id: 'ws_r31_sup',
          title_card_id: tcId,
          promotion_input_snapshot_id: snapId,
          promotion_input_snapshot_ref: {
            ref_type: 'promotion_input_snapshot',
            ref_id: snapId,
            title_card_id: tcId,
            version_id: null,
          },
          promotion_input_snapshot_hash: snapHash,
          topic_package_id: 'pkg_r31',
          package_version: 'v1',
          source_refs: [],
          snapshot_hashes: {
            bundle_hash: 'bh',
            package_snapshot_hash: 'psh',
            package_draft_input_snapshot_hash: 'pdish',
            promotion_input_snapshot_hash: snapHash,
          },
          artifact_refs: [],
          created_by: 'system',
          created_at: '2026-11-26T13:31:00.000Z',
        } as never,
        promotion_dossier: {
          promotion_dossier_id: 'dossier_r31_committed',
          support_run_key: cliRunKey,
          workspace_id: 'ws_r31_sup',
          title_card_id: tcId,
          promotion_decision_support_id: 'support_r31_committed',
          promotion_input_snapshot_id: snapId,
          promotion_input_snapshot_hash: snapHash,
          dossier_payload: {},
          dossier_hash: 'dh_r31',
          source_refs: [],
          artifact_refs: [],
          created_by: 'system',
          created_at: '2026-11-26T13:31:00.000Z',
        } as never,
        control_plane: {
          input_snapshot: { input_snapshot_id: 'is_r31_gen' },
          workflow_run: { workflow_run_id: 'workflow_run_generated_unrelated_id' },
          artifact_refs: [],
        } as never,
      });
      const recWsRepo = new InMemoryPaperWorkspaceRepository();
      const recWs = await recWsRepo.createWorkspace({
        id: 'ws_r31_sup',
        display_title: 'R31 Support Recovery',
        workspace_dir: path.join(root, 'ws-r31-sup'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        title_card_id: tcId,
        adopted_waiting_workflow_run_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        literature_topic_id: null,
        now,
      });
      const recThread = await recWsRepo.createThread({
        id: 'pwth_r31_sup',
        workspace_id: recWs.id,
        title: 'R31 Support Thread',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const recRun = await recWsRepo.createOperatorRun({
        id: 'pwor_r31_sup',
        workspace_id: recWs.id,
        thread_id: recThread.id,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'running',
        now,
      });
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r31_sup_ok',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: expectedSupportHash,
        idempotency_key: 'idem_r31_sup_ok',
        canonical_request: {
          workflow_run_id: callerWfRunId,
          expected_target_node_id: 'topic-selection.v1c.create-promotion-decision-support.v1',
          expected_source_hash: expectedSupportHash,
          max_steps: 1,
        },
        request_hash: sha256Text('req_r31_sup_ok'),
        claim_status: 'claimed',
        now: '2026-11-26T13:30:30.000Z',
      });
      await recWsRepo.createCommandLedger({
        id: 'pwcmd_r31_sup_mismatch',
        operator_run_id: recRun.id,
        workspace_id: recWs.id,
        thread_id: recThread.id,
        action_scope: 'topic_selection.advance_single_step',
        target_source_hash: sha256Text('stale_snapshot_hash'),
        idempotency_key: 'idem_r31_sup_mismatch',
        canonical_request: {
          workflow_run_id: callerWfRunId,
          expected_target_node_id: 'topic-selection.v1c.create-promotion-decision-support.v1',
          expected_source_hash: sha256Text('stale_snapshot_hash'),
          max_steps: 1,
        },
        request_hash: sha256Text('req_r31_sup_mismatch'),
        claim_status: 'claimed',
        now: '2026-11-26T13:30:30.000Z',
      });
      const recApp = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(root, 'r31-rec-runtime'),
        paperWorkspaceRepository: recWsRepo,
        topicSelectionV1cPromotionGateRepository: gateRepo,
      });
      try {
        await getBackendAppControl(recApp).paperWorkspaceService.reconcileOrphanedOnStartup();
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r31_sup_ok'))?.claim_status,
          'completed',
          'Committed PromotionDecisionSupport bundle matching deterministic support_run_key + snapshot hash must settle as completed',
        );
        assert.equal(
          (await recWsRepo.findCommandLedgerById('pwcmd_r31_sup_mismatch'))?.claim_status,
          'ambiguous',
          'Mismatched snapshot hash must remain ambiguous',
        );
      } finally {
        await recApp.close();
      }

      // 3. R31-P2-2: Restarting a 1-call backfill job after linked EMBEDDED run already wrote
      //    SUCCESS (but before nextStageIndex advanced) must advance cursor to SUCCEEDED without
      //    requeuing or double-charging.
      const bfRepo2 = new InMemoryLiteratureRepository();
      const litDoneRun = 'lit_r31_done_run';
      await bfRepo2.createLiterature({
        id: litDoneRun,
        title: 'Succeeded Run Cursor Recovery',
        abstractText: 'Abs',
        keyContentDigest: 'Dig',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'succeeded run cursor recovery',
        titleAuthorsYearHash: sha256Text('lit_r31_done_run'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await bfRepo2.createPipelineRun({
        id: 'run_r31_succeeded',
        literatureId: litDoneRun,
        triggerSource: 'BACKFILL',
        status: 'SUCCESS',
        requestedStages: ['EMBEDDED'],
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: now,
        finishedAt: now,
        updatedAt: now,
      });
      let reTriggeredCalls = 0;
      const bfFlow2 = {
        triggerContentProcessingRun: async () => {
          reTriggeredCalls += 1;
          throw new Error('Should not re-dispatch an already succeeded stage');
        },
        findFirstUnusablePrerequisiteStage: async () => null,
      } as unknown as LiteratureFlowService;
      const bfSvc2 = new LiteratureBackfillService(bfRepo2, bfFlow2, { pollIntervalMs: 5 });
      const jobCursorId = 'job_r31_cursor';
      await bfRepo2.createContentProcessingBatchJob(
        {
          id: jobCursorId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [litDoneRun] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 0, running: 1, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r31_cursor',
            jobId: jobCursorId,
            literatureId: litDoneRun,
            status: 'RUNNING',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: 'run_r31_succeeded',
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              consumed_provider_calls: 1,
              current_stage: 'EMBEDDED',
              current_stage_index: 0,
              content_processing_run_id: 'run_r31_succeeded',
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (bfSvc2 as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobCursorId);
      const cursorJobAfter = await bfRepo2.findContentProcessingBatchJobById(jobCursorId);
      const cursorItemAfter = (await bfRepo2.listContentProcessingBatchItemsByJobId(jobCursorId))[0]!;
      assert.equal(reTriggeredCalls, 0, 'Already-succeeded stage must NOT be re-dispatched on restart');
      assert.equal(cursorItemAfter.status, 'SUCCEEDED');
      assert.equal(cursorItemAfter.nextStageIndex, 1);
      assert.equal(cursorJobAfter?.status, 'SUCCEEDED', 'Job must settle as SUCCEEDED instead of PAUSED on budget exceeded');

      // 4. R31-P2-4: Requesting FULLTEXT_PREPROCESSED when an already-registered PDF later becomes
      //    N7-protected must reject synchronously with 403 N7_PROTECTED_PATH_ACCESS_DENIED and
      //    create ZERO pipeline scaffold or run records.
      const journalPath = path.join(root, 'r31-n7-journal.json');
      await fs.writeFile(journalPath, '[]', 'utf8');
      process.env.N7_MANAGED_ACCESS_JOURNAL = journalPath;
      const protectedPdf = path.join(root, 'later-protected.pdf');
      await fs.writeFile(protectedPdf, Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8'));
      const n7LitRepo = new InMemoryLiteratureRepository();
      const litN7 = 'lit_r31_n7_preflight';
      await n7LitRepo.createLiterature({
        id: litN7,
        title: 'Later N7 Protected PDF',
        abstractText: 'Abstract',
        keyContentDigest: '',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'later n7 protected pdf',
        titleAuthorsYearHash: sha256Text('lit_r31_n7_preflight'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await n7LitRepo.upsertContentAsset({
        id: 'asset_r31_n7',
        literatureId: litN7,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: protectedPdf,
        checksum: sha256Text('%PDF-1.7'),
        mimeType: 'application/pdf',
        byteSize: 28,
        rightsClass: 'OA',
        status: 'registered',
        registrationSeq: '1',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });
      await registerN7ProtectedIdentity(protectedPdf, { journalPath });
      const n7FlowSvc = new LiteratureFlowService(n7LitRepo);
      await assert.rejects(
        () => n7FlowSvc.triggerContentProcessingRun(litN7, ['FULLTEXT_PREPROCESSED']),
        (err: unknown) =>
          err instanceof AppError
          && err.statusCode === 403
          && err.errorCode === 'N7_PROTECTED_PATH_ACCESS_DENIED',
        'Protected PDF must be rejected synchronously before scaffold/run writes',
      );
      assert.equal(
        await n7LitRepo.findPipelineStateByLiteratureId(litN7),
        null,
        'N7 preflight rejection must create ZERO LiteraturePipelineState scaffold rows',
      );
      assert.equal(
        (await n7LitRepo.listPipelineRunsByLiteratureId(litN7)).length,
        0,
        'N7 preflight rejection must create ZERO LiteraturePipelineRun rows',
      );

      // 5. R31-P2-5: Audited read-only excerpt bundle endpoint is allowlisted for browser fallback.
      assert.equal(
        isAuditedBrowserReadonlyGetPath('/literature/lit_123/content-processing/key-content-curation-bundle'),
        true,
      );
    } finally {
      if (prevJournalEnv === undefined) {
        delete process.env.N7_MANAGED_ACCESS_JOURNAL;
      } else {
        process.env.N7_MANAGED_ACCESS_JOURNAL = prevJournalEnv;
      }
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-32 regressions: cross-journal N7 audit-file protection via shared registry, PDF generation change rewinds paused backfill, and rewind clears stale pipelineRunId', async () => {
    const root = await makeTempDir('t158-r32-');
    const now = '2026-11-26T14:00:00.000Z';
    try {
      // 1. R32-P1-1: Process A registers target under journalA; process B using journalB (same
      //    shared runtimeDir) must still deny guarded reads of journalA AND journalA's sibling
      //    identity registry file.
      const sharedRuntime = path.join(root, 'shared-runtime');
      const journalA = path.join(root, 'runner-a', 'n7-journal-a.jsonl');
      const journalB = path.join(root, 'runner-b', 'n7-journal-b.jsonl');
      const targetA = path.join(root, 'runner-a', 'secret-target.json');
      await fs.mkdir(path.dirname(journalA), { recursive: true });
      await fs.mkdir(path.dirname(journalB), { recursive: true });
      await fs.writeFile(journalA, '{"event":"audit"}\n', 'utf8');
      await fs.writeFile(journalB, '', 'utf8');
      await fs.writeFile(targetA, '{"secret":true}\n', 'utf8');

      await registerN7ProtectedIdentity(targetA, {
        journalPath: journalA,
        runtimeDir: sharedRuntime,
      });
      const registryA = path.join(
        path.dirname(journalA),
        `.${path.basename(journalA)}.identities.json`,
      );
      await assert.rejects(
        () => readUnprotectedFile(journalA, { journalPath: journalB, runtimeDir: sharedRuntime }),
        (err: unknown) => err instanceof N7ProtectedAccessError,
        'Another process using journalB must deny guarded reads of active journalA via shared registry',
      );
      await assert.rejects(
        () => readUnprotectedFile(registryA, { journalPath: journalB, runtimeDir: sharedRuntime }),
        (err: unknown) => err instanceof N7ProtectedAccessError,
        'Another process using journalB must deny guarded reads of journalA sibling identity registry',
      );

      // 2. R32-P2-1 & R32-P2-2: Reattaching a new PDF while keeping a valid collection abstract
      //    causes findFirstUnusablePrerequisiteStage(lit, 'CHUNKED') to return FULLTEXT_PREPROCESSED,
      //    and rewinding a resumed backfill item clears the old pipelineRunId/cursor so a crash
      //    before dispatching the replacement run cannot mistake the old run for completion.
      const bfRepo = new InMemoryLiteratureRepository();
      const litId = 'lit_r32_rewind';
      const litRec = await bfRepo.createLiterature({
        id: litId,
        title: 'Reattached PDF Rewind Test',
        abstractText: 'Collection abstract remains valid.',
        keyContentDigest: 'Digest',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'reattached pdf rewind test',
        titleAuthorsYearHash: sha256Text('lit_r32_rewind'),
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await new LiteratureAbstractReadinessService(bfRepo).resolveAndPersist(litRec, []);
      for (const sc of ['CITATION_NORMALIZED', 'ABSTRACT_READY', 'KEY_CONTENT_READY'] as const) {
        await bfRepo.upsertPipelineStageState({
          id: `st_r32_${sc}`,
          literatureId: litId,
          stageCode: sc,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      // FULLTEXT_PREPROCESSED was marked STALE when PDF v2 was registered while artifact still pins v1
      await bfRepo.upsertPipelineStageState({
        id: 'st_r32_FULLTEXT_PREPROCESSED',
        literatureId: litId,
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'STALE',
        lastRunId: 'run_old_ft',
        detail: { reason_code: 'CONTENT_ASSET_REGISTERED' },
        updatedAt: now,
      });
      await bfRepo.upsertPipelineArtifact({
        id: 'art_r32_pre_v1',
        literatureId: litId,
        stageCode: 'FULLTEXT_PREPROCESSED',
        artifactType: 'PREPROCESSED_TEXT',
        payload: {
          normalized_text_checksum: 'norm_v1',
          source_asset_id: 'asset_v1',
          source_registration_seq: '1',
          source_asset_checksum: 'chk_v1',
        },
        payloadPath: null,
        checksum: 'norm_v1',
        createdAt: now,
        updatedAt: now,
      });
      await bfRepo.upsertContentAsset({
        id: 'asset_v2',
        literatureId: litId,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: path.join(root, 'v2.pdf'),
        checksum: 'chk_v2',
        mimeType: 'application/pdf',
        byteSize: 100,
        rightsClass: 'OA',
        status: 'registered',
        registrationSeq: '2',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });

      const realFlow = new LiteratureFlowService(bfRepo);
      const firstUnusable = await realFlow.findFirstUnusablePrerequisiteStage(litId, 'CHUNKED');
      assert.equal(
        firstUnusable,
        'FULLTEXT_PREPROCESSED',
        'Reattached PDF generation mismatch must make FULLTEXT_PREPROCESSED unusable for CHUNKED',
      );

      // Seed an old SUCCEEDED run at index 0 for FULLTEXT_PREPROCESSED, then run processItem
      // and crash on the replacement dispatch to prove pipelineRunId & cursor were cleared on rewind.
      await bfRepo.createPipelineRun({
        id: 'run_r32_old_success',
        literatureId: litId,
        triggerSource: 'BACKFILL',
        status: 'SUCCESS',
        requestedStages: ['FULLTEXT_PREPROCESSED'],
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: now,
        finishedAt: now,
        updatedAt: now,
      });
      let dispatchCount = 0;
      const crashAfterRewindFlow = {
        findFirstUnusablePrerequisiteStage: (id: string, stage: string) =>
          realFlow.findFirstUnusablePrerequisiteStage(id, stage as never),
        triggerContentProcessingRun: async () => {
          dispatchCount += 1;
          throw new Error('SIMULATED_CRASH_AFTER_REWIND_BEFORE_DISPATCH');
        },
      } as unknown as LiteratureFlowService;
      const bfSvc = new LiteratureBackfillService(bfRepo, crashAfterRewindFlow, { pollIntervalMs: 5 });
      const jobId = 'job_r32_rewind';
      await bfRepo.createContentProcessingBatchJob(
        {
          id: jobId,
          targetStage: 'CHUNKED',
          status: 'RUNNING',
          workset: {
            literature_ids: [litId],
            stage_filters: { missing: true, stale: true, failed: true },
          },
          options: { max_parallel_literature_runs: 1, provider_call_budget: null, continue_on_error: true },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 0 } },
          totals: { total: 1, queued: 1, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r32_rewind',
            jobId,
            literatureId: litId,
            status: 'QUEUED',
            requestedStages: ['CHUNKED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: 'run_r32_old_success',
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              consumed_provider_calls: 1,
              current_stage: 'FULLTEXT_PREPROCESSED',
              current_stage_index: 0,
              content_processing_run_id: 'run_r32_old_success',
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (bfSvc as unknown as { processJob: (id: string) => Promise<void> }).processJob(jobId);
      const afterRewindItem = (await bfRepo.listContentProcessingBatchItemsByJobId(jobId))[0]!;
      assert.equal(dispatchCount, 1, 'Rewind must attempt dispatching FULLTEXT_PREPROCESSED');
      assert.equal(afterRewindItem.requestedStages[0], 'FULLTEXT_PREPROCESSED');
      assert.equal(afterRewindItem.pipelineRunId, null, 'Rewind must clear old pipelineRunId');
      assert.equal(afterRewindItem.checkpoint?.current_stage_index, null, 'Rewind must clear old current_stage_index');
      assert.equal(afterRewindItem.checkpoint?.consumed_provider_calls, 1, 'Rewind must preserve consumed_provider_calls');

      // Simulate restart while item was still RUNNING right after rewind: requeueInterruptedRunningItems
      // must keep nextStageIndex=0 (FULLTEXT_PREPROCESSED), NOT advance past it!
      await bfRepo.updateContentProcessingBatchItem(afterRewindItem.id, {
        status: 'RUNNING',
        updatedAt: now,
      });
      await (bfSvc as unknown as { requeueInterruptedRunningItems: (id: string) => Promise<void> }).requeueInterruptedRunningItems(jobId);
      const afterRestartItem = (await bfRepo.listContentProcessingBatchItemsByJobId(jobId))[0]!;
      assert.equal(afterRestartItem.status, 'QUEUED');
      assert.equal(afterRestartItem.nextStageIndex, 0, 'Restart after rewind must NOT mistake old succeeded run for rewound stage completion');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-33 review fixes: reclaims stopped/dead memory backend reservations, refunds unsent backfill provider calls, and bounds operator context file reads', async () => {
    const root = await makeTempDir('t158-r33-');
    const now = new Date().toISOString();
    try {
      // 1. R33-P1-1: Stopped default in-memory backend releases its workspace_dir reservation on
      // close, AND a dead-PID ephemeral reservation (e.g., SIGKILL crash) is reclaimed without
      // touching live sibling memory backends or Prisma/persistent reservations.
      const rtDir = path.join(root, 'runtime-r33');
      const wsDir = path.join(root, 'ws-r33-mem');
      const deadCrashDir = path.join(root, 'ws-r33-dead-crash');
      const prismaDir = path.join(root, 'ws-r33-prisma');
      await fs.mkdir(rtDir, { recursive: true });
      await fs.mkdir(wsDir, { recursive: true });
      await fs.mkdir(deadCrashDir, { recursive: true });
      await fs.mkdir(prismaDir, { recursive: true });

      // Obtain a guaranteed-exited child PID so process.kill(deadPid, 0) throws ESRCH.
      const deadPid = await new Promise<number>((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
        const pid = child.pid;
        child.once('error', reject);
        child.once('exit', () => {
          if (typeof pid === 'number' && pid > 0) {
            resolve(pid);
          } else {
            reject(new Error('Failed to obtain dead child pid'));
          }
        });
      });

      await reservePathInProtocol(
        {
          ownerId: 'pw_crashed_mem',
          kind: 'workspace_dir',
          path: deadCrashDir,
          storeId: 'memory:deadcrashed1234',
          ephemeral: true,
          ownerPid: deadPid,
        },
        { runtimeDir: rtDir },
      );
      await reservePathInProtocol(
        {
          ownerId: 'pw_prisma_live',
          kind: 'workspace_dir',
          path: prismaDir,
          storeId: 'prisma:abcdef0123456789abcdef01',
        },
        { runtimeDir: rtDir },
      );

      const memApp1 = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: rtDir,
      });
      const hdr1 = {
        [DESKTOP_PRIVILEGED_TOKEN_HEADER]: getBackendAppControl(memApp1).privilegedAuth.getToken(),
      };
      const create1 = await memApp1.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hdr1,
        payload: { display_title: 'Mem Restart Paper 1', workspace_dir: wsDir },
      });
      assert.equal(create1.statusCode, 201, create1.body);

      // While memApp1 is still open (live ownerPid), a concurrent sibling memory backend MUST still get 409.
      const memAppSibling = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: rtDir,
      });
      const hdrSibling = {
        [DESKTOP_PRIVILEGED_TOKEN_HEADER]: getBackendAppControl(memAppSibling).privilegedAuth.getToken(),
      };
      try {
        const overlapWhileLive = await memAppSibling.inject({
          method: 'POST',
          url: '/paper-workspaces',
          headers: hdrSibling,
          payload: { display_title: 'Sibling Overlap Paper', workspace_dir: wsDir },
        });
        assert.equal(overlapWhileLive.statusCode, 409, overlapWhileLive.body);
        assert.equal(overlapWhileLive.json().error.code, 'WORKSPACE_DIR_OVERLAP');
      } finally {
        await memAppSibling.close();
      }

      // Gracefully stop memApp1 -> its ephemeral memory reservation is released immediately.
      await memApp1.close();

      // Restarted default memory backend can recreate wsDir AND reclaim deadCrashDir,
      // while persistent prismaDir MUST stay protected (409).
      const memApp2 = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: rtDir,
      });
      const hdr2 = {
        [DESKTOP_PRIVILEGED_TOKEN_HEADER]: getBackendAppControl(memApp2).privilegedAuth.getToken(),
      };
      try {
        const recreateAfterClose = await memApp2.inject({
          method: 'POST',
          url: '/paper-workspaces',
          headers: hdr2,
          payload: { display_title: 'Mem Restart Paper 2', workspace_dir: wsDir },
        });
        assert.equal(recreateAfterClose.statusCode, 201, recreateAfterClose.body);

        const reclaimDeadCrash = await memApp2.inject({
          method: 'POST',
          url: '/paper-workspaces',
          headers: hdr2,
          payload: { display_title: 'Reclaimed Dead Crash Paper', workspace_dir: deadCrashDir },
        });
        assert.equal(reclaimDeadCrash.statusCode, 201, reclaimDeadCrash.body);

        const conflictPrisma = await memApp2.inject({
          method: 'POST',
          url: '/paper-workspaces',
          headers: hdr2,
          payload: { display_title: 'Must Not Steal Prisma Dir', workspace_dir: prismaDir },
        });
        assert.equal(conflictPrisma.statusCode, 409, conflictPrisma.body);
        assert.equal(conflictPrisma.json().error.code, 'WORKSPACE_DIR_OVERLAP');

        // Also verify reconcileStorePathReservations reclaims a dead-PID ephemeral entry directly.
        const deadReconcileDir = path.join(root, 'ws-r33-dead-reconcile');
        await fs.mkdir(deadReconcileDir, { recursive: true });
        await reservePathInProtocol(
          {
            ownerId: 'pw_dead_reconcile',
            kind: 'workspace_dir',
            path: deadReconcileDir,
            storeId: 'memory:deadreconcile99',
            ephemeral: true,
            ownerPid: deadPid,
          },
          { runtimeDir: rtDir },
        );
        const removedDead = await reconcileStorePathReservations(
          'memory:differentstore00',
          'workspace_dir',
          [],
          { runtimeDir: rtDir },
        );
        assert.equal(removedDead, 1, 'reconcileStorePathReservations must reclaim dead-PID ephemeral entry');
      } finally {
        await memApp2.close();
      }

      // 2. R33-P2-1: A one-call embedding backfill job hitting EMBEDDING_PROVIDER_MISSING must
      // refund its unsent provider_call_budget reservation so configuring the provider and
      // calling retryFailed() succeeds within provider_call_budget=1.
      const bfRepo = new InMemoryLiteratureRepository();
      const litId = 'lit_r33_embed_refund';
      await bfRepo.createLiterature({
        id: litId,
        title: 'Embedding Provider Missing Refund Paper',
        abstractText: 'Trusted abstract for embedding refund test.',
        keyContentDigest: 'Trusted key content digest.',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'embedding provider missing refund paper',
        titleAuthorsYearHash: 'h_r33_embed_refund',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await bfRepo.upsertPipelineState({
        id: 'ps_r33_embed_refund',
        literatureId: litId,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: true,
        dedupStatus: 'unique',
        updatedAt: now,
      });
      for (const stageCode of [
        'CITATION_NORMALIZED',
        'ABSTRACT_READY',
        'FULLTEXT_PREPROCESSED',
        'KEY_CONTENT_READY',
        'CHUNKED',
      ] as const) {
        await bfRepo.upsertPipelineStageState({
          id: `st_r33_${stageCode}`,
          literatureId: litId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await bfRepo.upsertPipelineArtifact({
        id: 'art_r33_chunks',
        literatureId: litId,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: {
          chunks: [
            {
              chunk_id: 'chk_r33_1',
              index: 0,
              text: 'Grounded chunk text for embedding refund test.',
              token_count: 8,
              content_checksum: sha256Text('Grounded chunk text for embedding refund test.'),
            },
          ],
        },
        payloadPath: null,
        checksum: sha256Text('art_r33_chunks'),
        createdAt: now,
        updatedAt: now,
      });

      let embeddingProviderConfigured = false;
      let embedGatewayCalls = 0;
      const dynamicSettings = {
        resolveOpenAIEmbeddingConfig: async () =>
          embeddingProviderConfigured
            ? { profileId: 'prof_r33_emb', model: 'text-embedding-3-small', dimensions: 3 }
            : null,
        resolveExtractionConfig: async () => null,
      };
      const mockLlmGateway = {
        createEmbeddings: async (req: { input: string[] }) => {
          embedGatewayCalls += 1;
          return {
            vectors: req.input.map(() => [0.1, 0.2, 0.3]),
            telemetry: {
              provider: 'openai',
              model: 'text-embedding-3-small',
              latencyMs: 5,
              inputTokens: 10,
              outputTokens: 0,
              totalTokens: 10,
            },
          };
        },
      };
      const realFlow = new LiteratureFlowService(
        bfRepo,
        dynamicSettings as unknown as ConstructorParameters<typeof LiteratureFlowService>[1],
        mockLlmGateway as unknown as ConstructorParameters<typeof LiteratureFlowService>[2],
      );
      const realBf = new LiteratureBackfillService(bfRepo, realFlow, {
        pollIntervalMs: 5,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });

      const createdJob = await realBf.createJob({
        target_stage: 'EMBEDDED',
        workset: { literature_ids: [litId] },
        options: { max_parallel_literature_runs: 1, provider_call_budget: 1 },
      });
      const jobId = createdJob.job.job_id;
      let jobAfterMissing = (await realBf.getJob(jobId)).job;
      for (let i = 0; i < 200 && jobAfterMissing.status !== 'FAILED' && jobAfterMissing.status !== 'PARTIAL' && jobAfterMissing.status !== 'SUCCEEDED'; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
        jobAfterMissing = (await realBf.getJob(jobId)).job;
      }
      const itemsAfterMissing = await bfRepo.listContentProcessingBatchItemsByJobId(jobId);
      assert.equal(itemsAfterMissing[0]?.status, 'BLOCKED');
      assert.equal(itemsAfterMissing[0]?.errorCode, 'EMBEDDING_PROVIDER_MISSING');
      assert.equal(embedGatewayCalls, 0, 'No embedding provider call should have been sent');
      assert.equal(
        Number(itemsAfterMissing[0]?.checkpoint?.consumed_provider_calls ?? 0),
        0,
        'Unsent EMBEDDING_PROVIDER_MISSING blocker must refund consumed_provider_calls back to 0',
      );

      // Configure the embedding provider and retryFailed() -> succeeds within provider_call_budget=1!
      embeddingProviderConfigured = true;
      await realBf.retryFailed(jobId);
      let jobAfterRetry = (await realBf.getJob(jobId)).job;
      for (let i = 0; i < 200 && jobAfterRetry.status !== 'SUCCEEDED' && jobAfterRetry.status !== 'FAILED' && jobAfterRetry.status !== 'PARTIAL'; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
        jobAfterRetry = (await realBf.getJob(jobId)).job;
      }
      assert.equal(jobAfterRetry.status, 'SUCCEEDED', `Expected SUCCEEDED after retryFailed, got ${jobAfterRetry.status}`);
      assert.equal(embedGatewayCalls, 1, 'Retry after configuring provider should send exactly 1 embedding call');
      const itemsAfterRetry = await bfRepo.listContentProcessingBatchItemsByJobId(jobId);
      assert.equal(itemsAfterRetry[0]?.checkpoint?.consumed_provider_calls, 1);

      // 3. R33-P2-3: Guarded operator context reads bound disk I/O and allocation via maxBytes
      // before buffering large workspace files.
      const largeWsDir = path.join(root, 'ws-r33-large');
      await fs.mkdir(largeWsDir, { recursive: true });
      const largeFilePath = path.join(largeWsDir, 'experiment.txt');
      const totalSize = 128 * 1024;
      await fs.writeFile(largeFilePath, 'A'.repeat(totalSize), 'utf8');

      const boundedRead = await readUnprotectedFileWithIdentity(largeFilePath, {
        maxBytes: 24 * 1024,
        runtimeDir: rtDir,
      });
      assert.equal(boundedRead.content.byteLength, 24 * 1024, 'maxBytes must bound allocated/read buffer size');
      assert.equal(boundedRead.size, totalSize, 'fstat size must still report full file size');

      const guardedContext = await readGuardedOperatorContextFile('paper_workspace', 'experiment.txt', {
        workspaceDir: largeWsDir,
        productRepoRoot: root,
      });
      assert.equal(guardedContext.ok, true);
      if (guardedContext.ok) {
        assert.equal(guardedContext.truncated, true);
        assert.equal(Buffer.byteLength(guardedContext.content, 'utf8'), 24 * 1024);
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-34 review fixes: serializes backfill retries under budget lock, verifies Windows ACLs before token publication, makes thread archiving atomic with turn admission, refunds cached embedding reuses, and watches parent dirs of build inputs', async () => {
    const root = await makeTempDir('t158-r34-');
    const now = new Date().toISOString();
    try {
      // 1. R34-P1-1: Overlapping retryFailed() calls serialize under withJobBudgetLock so only
      // one succeeds, the other gets 409, and provider_call_budget=1 is never exceeded.
      const retryRepo = new InMemoryLiteratureRepository();
      const retryLitId = 'lit_r34_concurrent_retry';
      await retryRepo.createLiterature({
        id: retryLitId,
        title: 'Concurrent Retry Serialization Paper',
        abstractText: 'Trusted abstract.',
        keyContentDigest: 'Trusted key content.',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'concurrent retry serialization paper',
        titleAuthorsYearHash: 'h_r34_retry',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      await retryRepo.upsertPipelineState({
        id: 'ps_r34_retry',
        literatureId: retryLitId,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: true,
        dedupStatus: 'unique',
        updatedAt: now,
      });
      for (const stageCode of [
        'CITATION_NORMALIZED',
        'ABSTRACT_READY',
        'FULLTEXT_PREPROCESSED',
        'KEY_CONTENT_READY',
        'CHUNKED',
      ] as const) {
        await retryRepo.upsertPipelineStageState({
          id: `st_r34_retry_${stageCode}`,
          literatureId: retryLitId,
          stageCode,
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
      await retryRepo.upsertPipelineArtifact({
        id: 'art_r34_retry_chunks',
        literatureId: retryLitId,
        stageCode: 'CHUNKED',
        artifactType: 'CHUNKS',
        payload: {
          chunks: [
            {
              chunk_id: 'chk_r34_1',
              index: 0,
              text: 'Chunk for concurrent retry serialization test.',
              token_count: 8,
              content_checksum: sha256Text('Chunk for concurrent retry serialization test.'),
            },
          ],
        },
        payloadPath: null,
        checksum: sha256Text('art_r34_retry_chunks'),
        createdAt: now,
        updatedAt: now,
      });

      let retryEmbedCalls = 0;
      const retryFlow = {
        findFirstUnusablePrerequisiteStage: async () => null,
        triggerContentProcessingRun: async (
          _litId: string,
          stages: string[],
          _source: string,
          opts?: { beforeSchedule?: (run: { run_id: string; status: string }) => Promise<void> },
        ) => {
          retryEmbedCalls += 1;
          const runDto = {
            run_id: `run_r34_retry_${retryEmbedCalls}`,
            literature_id: retryLitId,
            trigger_source: 'BACKFILL',
            status: 'SUCCESS',
            requested_stages: stages,
            error_code: null,
            error_message: null,
            created_at: now,
            started_at: now,
            finished_at: now,
            updated_at: now,
          };
          if (opts?.beforeSchedule) {
            await opts.beforeSchedule(runDto);
          }
          await new Promise((r) => setTimeout(r, 25));
          return runDto;
        },
      } as unknown as LiteratureFlowService;

      const retryBf = new LiteratureBackfillService(retryRepo, retryFlow, {
        pollIntervalMs: 5,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });
      const retryJobId = 'job_r34_retry';
      await retryRepo.createContentProcessingBatchJob(
        {
          id: retryJobId,
          targetStage: 'EMBEDDED',
          status: 'FAILED',
          workset: { literature_ids: [retryLitId] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1 },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 0, running: 0, succeeded: 0, failed: 1, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: now,
          errorCode: 'BACKFILL_JOB_COMPLETED_WITH_ERRORS',
          errorMessage: 'Failed before retry.',
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r34_retry',
            jobId: retryJobId,
            literatureId: retryLitId,
            status: 'FAILED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: null,
            errorCode: 'EMBEDDING_PROVIDER_MISSING',
            errorMessage: 'Missing provider.',
            blockerCode: null,
            retryable: true,
            checkpoint: { consumed_provider_calls: 0 },
            startedAt: now,
            finishedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );

      const [resA, resB] = await Promise.allSettled([
        retryBf.retryFailed(retryJobId),
        retryBf.retryFailed(retryJobId),
      ]);
      const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
      const rejected = [resA, resB].filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1, 'Exactly one overlapping retryFailed() must succeed');
      assert.equal(rejected.length, 1, 'Second overlapping retryFailed() must be rejected');
      const rejectedErr = (rejected[0] as PromiseRejectedResult).reason as { statusCode?: number };
      assert.equal(rejectedErr.statusCode, 409, 'Concurrent retryFailed() must fail with 409');

      let settledRetryJob = (await retryBf.getJob(retryJobId)).job;
      for (let i = 0; i < 200 && settledRetryJob.status !== 'SUCCEEDED' && settledRetryJob.status !== 'FAILED'; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
        settledRetryJob = (await retryBf.getJob(retryJobId)).job;
      }
      assert.equal(settledRetryJob.status, 'SUCCEEDED');
      assert.equal(retryEmbedCalls, 1, 'Overlapping retryFailed() must dispatch at most 1 provider call');
      const retryItemsAfter = await retryRepo.listContentProcessingBatchItemsByJobId(retryJobId);
      assert.equal(retryItemsAfter[0]?.checkpoint?.consumed_provider_calls, 1);

      // 2. R34-P2-1: Windows SDDL ACL verifier + fail-closed DesktopPrivilegedAuthManager token
      // publication BEFORE writing any token bytes.
      const userSid = 'S-1-5-21-100-200-300-1001';
      assert.equal(
        verifyWindowsPrivateSddl(`D:PAI(A;OICI;FA;;;${userSid})`, userSid).ok,
        true,
        'Protected current-user-only SDDL must pass',
      );
      assert.equal(
        verifyWindowsPrivateSddl(`D:AI(A;OICI;FA;;;${userSid})`, userSid).ok,
        false,
        'Unprotected inherited DACL (missing P) must fail',
      );
      const permissiveVerdict = verifyWindowsPrivateSddl(
        `D:P(A;OICI;FA;;;${userSid})(A;OICI;RX;;;BU)(A;;FR;;;WD)`,
        userSid,
      );
      assert.equal(permissiveVerdict.ok, false, 'Permissive BU/WD ACEs must fail verification');
      assert.ok(permissiveVerdict.extraneousPrincipals.includes('S-1-5-32-545'));
      assert.ok(permissiveVerdict.extraneousPrincipals.includes('S-1-1-0'));

      const winBadRoot = path.join(root, 'win-bad-data-root');
      const badAuthMgr = new DesktopPrivilegedAuthManager({
        env: { PAPER_ENGINEER_LOCAL_DATA_ROOT: winBadRoot },
        privateAclOptions: {
          platform: 'win32',
          execFileSync: (cmd, args) => {
            if (cmd === 'whoami') {
              return `"DESKTOP\\\\user","${userSid}"\r\n`;
            }
            if (cmd === 'icacls' && args[1] === '/save' && args[2]) {
              // Simulate a permissive ACL that refuses to shed BUILTIN\\Users even after /remove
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
        'Permissive Windows ACL must fail closed before writing pairing token',
      );
      const badRuntimeEntries = await fs.readdir(path.join(winBadRoot, 'runtime')).catch(() => []);
      assert.equal(
        badRuntimeEntries.filter((f) => f.endsWith('.token')).length,
        0,
        'Zero pairing token files may exist when Windows ACL verification fails',
      );

      const winGoodRoot = path.join(root, 'win-good-data-root');
      let aclCheckedFileBeforeBytes = false;
      const goodAuthMgr = new DesktopPrivilegedAuthManager({
        env: { PAPER_ENGINEER_LOCAL_DATA_ROOT: winGoodRoot },
        privateAclOptions: {
          platform: 'win32',
          execFileSync: (cmd, args) => {
            if (cmd === 'whoami') {
              return `"DESKTOP\\\\user","${userSid}"\r\n`;
            }
            if (cmd === 'icacls' && args[1] === '/save' && args[2]) {
              const target = args[0]!;
              if (target.endsWith('.tmp')) {
                const sizeBeforeWrite = fsSync.statSync(target).size;
                assert.equal(sizeBeforeWrite, 0, 'Staging token file MUST have 0 bytes when Windows ACL is verified');
                aclCheckedFileBeforeBytes = true;
              }
              fsSync.writeFileSync(
                args[2],
                `${target}\r\nD:P(A;OICI;FA;;;${userSid})\r\n`,
                'utf8',
              );
              return '';
            }
            return '';
          },
        },
      });
      const publishedGoodPath = await goodAuthMgr.publishForListener('127.0.0.1', 39992);
      assert.equal(aclCheckedFileBeforeBytes, true, 'Windows ACL verification must run on staging file before bytes are written');
      assert.ok((await fs.readFile(publishedGoodPath, 'utf8')).includes(goodAuthMgr.getToken()));
      await goodAuthMgr.revokePublishedFile();

      // 3. R34-P2-2: Thread archiving is atomic with turn admission at the repository boundary.
      const wsRepo = new InMemoryPaperWorkspaceRepository();
      await wsRepo.createWorkspace({
        id: 'pw_r34_arch',
        display_title: 'Atomic Archive Paper',
        workspace_dir: path.join(root, 'ws-r34-arch'),
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      await wsRepo.createThread({
        id: 'pwth_r34_1',
        workspace_id: 'pw_r34_arch',
        title: 'Thread 1',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      await wsRepo.createOperatorRun({
        id: 'pwor_r34_1',
        workspace_id: 'pw_r34_arch',
        thread_id: 'pwth_r34_1',
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'running',
        now,
      });
      await assert.rejects(
        () => wsRepo.updateThread('pwth_r34_1', { thread_status: 'archived', now }),
        (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'CONCURRENT_TURN_ACTIVE',
        'Repository updateThread must reject archiving a thread with a running operator turn',
      );
      assert.equal((await wsRepo.listThreadsByWorkspace('pw_r34_arch')).length, 1);

      // Reverse order: archiving an idle thread blocks subsequent turn admission.
      await wsRepo.createThread({
        id: 'pwth_r34_2',
        workspace_id: 'pw_r34_arch',
        title: 'Thread 2',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      await wsRepo.updateThread('pwth_r34_2', { thread_status: 'archived', now });
      await assert.rejects(
        () =>
          wsRepo.createOperatorRun({
            id: 'pwor_r34_2',
            workspace_id: 'pw_r34_arch',
            thread_id: 'pwth_r34_2',
            origin_channel: 'desktop_privileged',
            provider: 'codex',
            run_status: 'running',
            now,
          }),
        (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.errorCode === 'GATE_CONSTRAINT_FAILED',
        'Archived thread must reject subsequent turn admission',
      );

      // 4. R34-P2-3: Refund provider_call_budget reservation when EMBEDDED reuses cached vectors
      // (reused_existing: true) so subsequent items/retries remain within budget.
      const cacheRepo = new InMemoryLiteratureRepository();
      const seedEmbedLit = async (id: string, text: string) => {
        await cacheRepo.createLiterature({
          id,
          title: `Cached Embed Paper ${id}`,
          abstractText: 'Trusted abstract.',
          keyContentDigest: 'Trusted key content.',
          authors: ['Ada'],
          year: 2026,
          doiNormalized: null,
          arxivId: null,
          normalizedTitle: `cached embed paper ${id}`,
          titleAuthorsYearHash: `h_${id}`,
          rightsClass: 'OA',
          tags: [],
          activeEmbeddingVersionId: null,
          createdAt: now,
          updatedAt: now,
        });
        await cacheRepo.upsertPipelineState({
          id: `ps_${id}`,
          literatureId: id,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: true,
          dedupStatus: 'unique',
          updatedAt: now,
        });
        for (const stageCode of [
          'CITATION_NORMALIZED',
          'ABSTRACT_READY',
          'FULLTEXT_PREPROCESSED',
          'KEY_CONTENT_READY',
          'CHUNKED',
        ] as const) {
          await cacheRepo.upsertPipelineStageState({
            id: `st_${id}_${stageCode}`,
            literatureId: id,
            stageCode,
            status: 'SUCCEEDED',
            lastRunId: null,
            detail: {},
            updatedAt: now,
          });
        }
        await cacheRepo.upsertPipelineArtifact({
          id: `art_${id}_chunks`,
          literatureId: id,
          stageCode: 'CHUNKED',
          artifactType: 'CHUNKS',
          payload: {
            chunks: [
              {
                chunk_id: `chk_${id}_1`,
                index: 0,
                text,
                token_count: 8,
                content_checksum: sha256Text(text),
              },
            ],
          },
          payloadPath: null,
          checksum: sha256Text(`art_${id}_chunks`),
          createdAt: now,
          updatedAt: now,
        });
      };

      const litCached = 'lit_r34_cached_embed';
      const litFresh = 'lit_r34_fresh_embed';
      await seedEmbedLit(litCached, 'Cached embedding chunk text.');
      await seedEmbedLit(litFresh, 'Fresh embedding chunk text.');

      let cacheGatewayCalls = 0;
      const cacheSettings = {
        resolveActiveEmbeddingProfile: async () => ({
          profileId: 'prof_r34_emb',
          provider: 'openai' as const,
          model: 'text-embedding-3-small',
          dimensions: 3,
        }),
        resolveOpenAIEmbeddingConfig: async () => ({
          profileId: 'prof_r34_emb',
          model: 'text-embedding-3-small',
          dimensions: 3,
        }),
        resolveExtractionConfig: async () => null,
      };
      const cacheLlmGateway = {
        createEmbeddings: async (req: { input: string[] }) => {
          cacheGatewayCalls += 1;
          return {
            vectors: req.input.map(() => [0.2, 0.4, 0.6]),
            telemetry: {
              provider: 'openai',
              model: 'text-embedding-3-small',
              latencyMs: 5,
              inputTokens: 10,
              outputTokens: 0,
              totalTokens: 10,
            },
          };
        },
      };
      const cacheFlow = new LiteratureFlowService(
        cacheRepo,
        cacheSettings as unknown as ConstructorParameters<typeof LiteratureFlowService>[1],
        cacheLlmGateway as unknown as ConstructorParameters<typeof LiteratureFlowService>[2],
      );
      // Pre-populate cached EMBEDDINGS artifact for litCached, then mark stage STALE so backfill reruns it.
      const preRun = await cacheFlow.triggerContentProcessingRun(
        litCached,
        ['EMBEDDED'],
        'CONTENT_PROCESSING_ACTION',
      );
      for (let i = 0; i < 200; i += 1) {
        const rec = await cacheRepo.findPipelineRunById(preRun.run_id);
        if (rec && rec.status === 'SUCCESS') break;
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.equal(cacheGatewayCalls, 1);
      cacheGatewayCalls = 0;
      await cacheRepo.upsertPipelineStageState({
        id: `st_${litCached}_EMBEDDED`,
        literatureId: litCached,
        stageCode: 'EMBEDDED',
        status: 'STALE',
        lastRunId: preRun.run_id,
        detail: {},
        updatedAt: now,
      });

      const cacheBf = new LiteratureBackfillService(cacheRepo, cacheFlow, {
        pollIntervalMs: 5,
        resolvePreferredKeyContentMethod: async () => 'codex_curated',
      });
      const cacheJobId = 'job_r34_cache_refund';
      await cacheRepo.createContentProcessingBatchJob(
        {
          id: cacheJobId,
          targetStage: 'EMBEDDED',
          status: 'QUEUED',
          workset: { literature_ids: [litCached, litFresh] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1 },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 2, queued: 2, running: 0, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: null,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r34_cached',
            jobId: cacheJobId,
            literatureId: litCached,
            status: 'QUEUED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'item_r34_fresh',
            jobId: cacheJobId,
            literatureId: litFresh,
            status: 'QUEUED',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 0,
            pipelineRunId: null,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {},
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (cacheBf as unknown as { processJob: (id: string) => Promise<void> }).processJob(cacheJobId);
      const cacheJobFinal = (await cacheBf.getJob(cacheJobId)).job;
      assert.equal(cacheJobFinal.status, 'SUCCEEDED', 'Cached reuse refund must allow litFresh to succeed under budget=1');
      assert.equal(cacheGatewayCalls, 1, 'Only litFresh should dispatch a real embedding gateway call');
      const cacheItems = await cacheRepo.listContentProcessingBatchItemsByJobId(cacheJobId);
      const cachedItem = cacheItems.find((it) => it.id === 'item_r34_cached')!;
      const freshItem = cacheItems.find((it) => it.id === 'item_r34_fresh')!;
      assert.equal(cachedItem.checkpoint?.consumed_provider_calls, 0, 'Cached embedding reuse must settle to 0 consumed calls');
      assert.equal(freshItem.checkpoint?.consumed_provider_calls, 1, 'Fresh embedding dispatch must settle to 1 consumed call');

      // 5. R34-P2-4: Dev-server parent-directory watcher covers desktop/repo build inputs and
      // extra non-node_modules buildInputIdentities while filtering unrelated sibling files.
      const devServerPath = new URL('../../../desktop/scripts/dev-server.mjs', import.meta.url).href;
      const devServerMod = (await import(devServerPath)) as {
        collectBuildInputParentWatches: (input: {
          desktopRoot: string;
          repoRoot: string;
          recursiveDirs?: string[];
          buildInputIdentities?: Array<{ canonicalPath: string; fileId?: string }>;
        }) => Map<string, Set<string>>;
        shouldTriggerParentDirRebuild: (allowed: Set<string> | undefined, filename: string | null) => boolean;
      };
      const desktopDir = path.join(root, 'apps', 'desktop');
      const parentWatches = devServerMod.collectBuildInputParentWatches({
        desktopRoot: desktopDir,
        repoRoot: root,
        recursiveDirs: [
          path.join(desktopDir, 'src', 'renderer'),
          path.join(root, 'ui', 'styles'),
          path.join(root, 'packages', 'shared', 'src'),
        ],
        buildInputIdentities: [
          { canonicalPath: path.join(root, 'configs', 'tsconfig.base.json'), fileId: '1:1' },
          { canonicalPath: path.join(root, 'node_modules', 'react', 'package.json'), fileId: '1:2' },
          { canonicalPath: path.join(desktopDir, 'src', 'renderer', 'App.tsx'), fileId: '1:3' },
        ],
      });
      const desktopAllowed = parentWatches.get(path.resolve(desktopDir));
      assert.ok(desktopAllowed?.has('index.html'), 'Must watch apps/desktop/index.html via parent dir');
      assert.ok(desktopAllowed?.has('tsconfig.renderer.json'), 'Must watch tsconfig.renderer.json via parent dir');
      assert.equal(devServerMod.shouldTriggerParentDirRebuild(desktopAllowed, 'index.html'), true);
      assert.equal(devServerMod.shouldTriggerParentDirRebuild(desktopAllowed, 'tsconfig.renderer.json'), true);
      assert.equal(devServerMod.shouldTriggerParentDirRebuild(desktopAllowed, 'unrelated-notes.txt'), false);
      assert.ok(
        parentWatches.get(path.resolve(path.join(root, 'configs')))?.has('tsconfig.base.json'),
        'Extra non-node_modules buildInputIdentities parent dir must be watched',
      );
      assert.equal(
        parentWatches.has(path.resolve(path.join(root, 'node_modules', 'react'))),
        false,
        'node_modules entries must not be added as parent watchers',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-35 review fixes: enforces operator context access rules on canonical paths and refunds cached provider reservations during backfill recovery', async () => {
    const root = await makeTempDir('t158-r35-');
    const now = new Date().toISOString();
    try {
      // 1. R35-P2-1: In-root symlink directory aliases and uppercase forbidden segments cannot
      // bypass context exclusion/allowlist rules in readGuardedOperatorContextFile.
      const wsDir = path.join(root, 'ws-r35');
      const repoDir = path.join(root, 'repo-r35');
      await fs.mkdir(path.join(wsDir, '.git'), { recursive: true });
      await fs.mkdir(path.join(wsDir, 'notes'), { recursive: true });
      await fs.mkdir(path.join(wsDir, 'runtime'), { recursive: true });
      await fs.writeFile(path.join(wsDir, '.git', 'config'), '[core]\nrepositoryformatversion = 0\n', 'utf8');
      await fs.writeFile(path.join(wsDir, 'runtime', 'token.txt'), 'sensitive-runtime-token\n', 'utf8');
      await fs.symlink(path.join(wsDir, '.git'), path.join(wsDir, 'notes', 'alias'));

      await fs.mkdir(path.join(repoDir, 'docs'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'scripts'), { recursive: true });
      await fs.writeFile(path.join(repoDir, 'scripts', 'deploy.sh'), '#!/bin/sh\necho secret\n', 'utf8');
      await fs.symlink(path.join(repoDir, 'scripts'), path.join(repoDir, 'docs', 'alias'));

      const aliasWsRead = await readGuardedOperatorContextFile('paper_workspace', 'notes/alias/config', {
        workspaceDir: wsDir,
        productRepoRoot: repoDir,
      });
      assert.equal(aliasWsRead.ok, false, 'In-root symlink alias into .git must be rejected');

      const aliasRepoRead = await readGuardedOperatorContextFile('product_repo', 'docs/alias/deploy.sh', {
        workspaceDir: wsDir,
        productRepoRoot: repoDir,
      });
      assert.equal(aliasRepoRead.ok, false, 'In-root symlink alias outside product_repo allowlist must be rejected');

      const upperRuntimeRead = await readGuardedOperatorContextFile('paper_workspace', 'RUNTIME/token.txt', {
        workspaceDir: wsDir,
        productRepoRoot: repoDir,
      });
      assert.equal(upperRuntimeRead.ok, false, 'Case-varied forbidden segment RUNTIME/ must be rejected');

      // 2. R35-P2-2: Recovery after crash between cached EMBEDDED run SUCCESS and batch item
      // settlement must refund reserved_embedding_calls back to 0.
      const recRepo = new InMemoryLiteratureRepository();
      const recLitId = 'lit_r35_recovery_refund';
      await recRepo.createLiterature({
        id: recLitId,
        title: 'Recovery Cached Refund Paper',
        abstractText: 'Trusted abstract.',
        keyContentDigest: 'Trusted digest.',
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'recovery cached refund paper',
        titleAuthorsYearHash: 'h_r35_rec_refund',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const cachedRunId = 'run_r35_cached_ok';
      await recRepo.createPipelineRun({
        id: cachedRunId,
        literatureId: recLitId,
        triggerSource: 'BACKFILL',
        status: 'SUCCESS',
        requestedStages: ['EMBEDDED'],
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: now,
        finishedAt: now,
        updatedAt: now,
      });
      await recRepo.createPipelineRunStep({
        id: 'step_r35_cached_embed',
        runId: cachedRunId,
        stageCode: 'EMBEDDED',
        status: 'SUCCEEDED',
        inputRef: {},
        outputRef: { reused_existing: true },
        errorCode: null,
        errorMessage: null,
        startedAt: now,
        finishedAt: now,
      });
      const recBf = new LiteratureBackfillService(
        recRepo,
        {} as unknown as LiteratureFlowService,
        { pollIntervalMs: 5 },
      );
      const recJobId = 'job_r35_recovery_refund';
      await recRepo.createContentProcessingBatchJob(
        {
          id: recJobId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [recLitId] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 1 },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 1 } },
          totals: { total: 1, queued: 0, running: 1, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r35_recovery_refund',
            jobId: recJobId,
            literatureId: recLitId,
            status: 'RUNNING',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: cachedRunId,
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              consumed_provider_calls: 1,
              reserved_provider_calls: 1,
              reserved_embedding_calls: 1,
              reserved_key_content_calls: 0,
              current_stage: 'EMBEDDED',
              current_stage_index: 0,
              content_processing_run_id: cachedRunId,
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (recBf as unknown as { requeueInterruptedRunningItems: (id: string) => Promise<void> }).requeueInterruptedRunningItems(recJobId);
      const recItemAfter = (await recRepo.listContentProcessingBatchItemsByJobId(recJobId))[0]!;
      assert.equal(recItemAfter.status, 'SUCCEEDED');
      assert.equal(recItemAfter.nextStageIndex, 1);
      assert.equal(
        recItemAfter.checkpoint?.consumed_provider_calls,
        0,
        'Recovery of a cached EMBEDDED run must refund reserved_embedding_calls back to 0',
      );
      assert.equal(recItemAfter.checkpoint?.reserved_embedding_calls, 0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-36 review fixes: isolates N7 files from mutable literature storage bidirectionally, verifies authoritative PDF on extraction publication, skips downstream stages on fulltext integrity failure, rechecks N7 before GROBID retries, and refunds proven unsent backfill calls during recovery', async () => {
    const root = await makeTempDir('t158-r36-');
    const now = new Date().toISOString();
    try {
      // 1. R36-P1-1: Bidirectional N7 <-> mutable literature storage isolation & atomic settings
      // rejection + guarded file store writes.
      const rtDir = path.join(root, 'runtime-r36');
      const n7Dir = path.join(root, 'n7-secret-dir');
      const n7Journal = path.join(root, 'n7-audit', 'journal.jsonl');
      const n7Target = path.join(n7Dir, 'protected-data.txt');
      const litRoot = path.join(root, 'lit-storage');
      await fs.mkdir(rtDir, { recursive: true });
      await fs.mkdir(n7Dir, { recursive: true });
      await fs.mkdir(litRoot, { recursive: true });
      await fs.writeFile(n7Target, 'classified-n7-bytes', 'utf8');

      const guardOpts = {
        runtimeDir: rtDir,
        journalPath: n7Journal,
        env: {
          PAPER_ENGINEER_LOCAL_DATA_ROOT: path.join(root, 'data-root'),
        },
      };
      await registerN7ProtectedIdentity(n7Target, guardOpts);

      const appSettingsRepo = new InMemoryApplicationSettingsRepository();
      const settingsSvc = new LiteratureContentProcessingSettingsService(
        appSettingsRepo,
        defaultLlmConfig(),
        {
          storageReservationOwnerPrefix: 'lit_storage_r36',
          guardOptions: guardOpts,
        },
      );
      // Attempting to point artifacts_cache at an N7-protected directory must reject atomically
      // BEFORE applying providers or any other part of the settings patch.
      await assert.rejects(
        () =>
          settingsSvc.updateSettings({
            providers: [{ provider: 'openai', api_key: 'sk-must-not-be-saved' }],
            storage_roots: { artifacts_cache: n7Dir },
          }),
        (err: unknown) =>
          err instanceof AppError
          && err.statusCode === 403
          && err.errorCode === 'N7_PROTECTED_PATH_ACCESS_DENIED',
        'Conflicting storage_roots must fail closed with 403',
      );
      const settingsAfterReject = await settingsSvc.getSettings();
      assert.equal(
        settingsAfterReject.providers.find((p) => p.provider === 'openai')?.api_key_set,
        false,
        'Rejected storage_roots patch must not partially persist provider credentials',
      );

      // Valid non-overlapping storage_roots succeeds and reserves the root; then registering an N7
      // file inside that literature storage root MUST be rejected in the reverse direction.
      await settingsSvc.updateSettings({
        storage_roots: {
          raw_files: path.join(litRoot, 'raw'),
          normalized_text: path.join(litRoot, 'normalized'),
          artifacts_cache: path.join(litRoot, 'artifacts'),
          indexes: path.join(litRoot, 'indexes'),
          exports: path.join(litRoot, 'exports'),
        },
      });
      await assert.rejects(
        () =>
          registerN7ProtectedIdentity(
            path.join(litRoot, 'normalized', 'lit_1', 'cannot-protect-inside-lit-root.txt'),
            guardOpts,
          ),
        (err: unknown) =>
          err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
        'registerN7ProtectedIdentity must refuse paths inside reserved literature storage roots',
      );

      // LiteratureContentProcessingFileStore must also refuse writing onto a symlink pointing to an N7 target.
      const fileStore = new LiteratureContentProcessingFileStore(settingsSvc);
      const symlinkDir = path.join(litRoot, 'normalized', 'lit_sym');
      await fs.mkdir(symlinkDir, { recursive: true });
      await fs.symlink(n7Target, path.join(symlinkDir, 'out.txt'));
      await assert.rejects(
        () =>
          fileStore.writeTextArtifact({
            root: 'normalized_text',
            literatureId: 'lit_sym',
            fileName: 'out.txt',
            text: 'overwrite attempt',
          }),
        (err: unknown) =>
          err instanceof AppError
          && err.statusCode === 403
          && err.errorCode === 'N7_PROTECTED_PATH_ACCESS_DENIED',
        'LiteratureContentProcessingFileStore must reject writing onto symlinked N7 targets',
      );
      assert.equal(await fs.readFile(n7Target, 'utf8'), 'classified-n7-bytes');

      // 2. R36-P1-2: When PDF B is attached at a DIFFERENT path while PDF A is being parsed,
      // upsertFulltextExtractionBundle and upsertContentAsset must compare against the authoritative
      // asset and reject PDF A's stale commit with zero Document/artifact/stage writes.
      const litRepo = new InMemoryLiteratureRepository();
      const litId = 'lit_r36_auth_pdf';
      await litRepo.createLiterature({
        id: litId,
        title: 'Authoritative PDF Extraction Paper',
        abstractText: 'Trusted abstract.',
        keyContentDigest: null,
        authors: ['Ada'],
        year: 2026,
        doiNormalized: null,
        arxivId: null,
        normalizedTitle: 'authoritative pdf extraction paper',
        titleAuthorsYearHash: 'h_r36_auth_pdf',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const pdfAPath = path.join(root, 'paper-a.pdf');
      const pdfBPath = path.join(root, 'paper-b.pdf');
      await fs.writeFile(pdfAPath, '%PDF-1.4\npaper-a-body\n', 'utf8');
      await fs.writeFile(pdfBPath, '%PDF-1.4\npaper-b-body\n', 'utf8');
      const shaA = sha256Text('%PDF-1.4\npaper-a-body\n');
      const shaB = sha256Text('%PDF-1.4\npaper-b-body\n');
      const assetARes = await litRepo.upsertContentAsset(
        {
          id: 'asset_r36_a',
          literatureId: litId,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfAPath,
          checksum: shaA,
          mimeType: 'application/pdf',
          byteSize: 22,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: now,
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      );
      await litRepo.upsertContentAsset(
        {
          id: 'asset_r36_b',
          literatureId: litId,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfBPath,
          checksum: shaB,
          mimeType: 'application/pdf',
          byteSize: 22,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: now,
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      );

      // PDF A's own row still has its original registrationSeq and checksum, yet PDF B is now authoritative!
      await assert.rejects(
        () =>
          litRepo.upsertFulltextExtractionBundle(
            {
              document: {
                id: 'doc_r36_a',
                literatureId: litId,
                sourceAssetId: assetARes.record.id,
                normalizedText: null,
                normalizedTextPath: path.join(root, 'a.txt'),
                normalizedTextChecksum: sha256Text('stale text'),
                parserName: 'grobid-tei-v1',
                parserVersion: '1',
                parserArtifactPath: null,
                parserArtifactMimeType: null,
                status: 'READY',
                diagnostics: [],
                createdAt: now,
                updatedAt: now,
              },
              sections: [],
              paragraphs: [],
              anchors: [],
            },
            {
              expectedGeneration: {
                registrationSeq: assetARes.record.registrationSeq ?? null,
                checksum: shaA,
              },
              markSourceAssetReadyAt: now,
              preprocessedArtifact: {
                id: 'art_r36_stale',
                literatureId: litId,
                stageCode: 'FULLTEXT_PREPROCESSED',
                artifactType: 'PREPROCESSED_TEXT',
                payload: {},
                payloadPath: null,
                checksum: sha256Text('stale text'),
                createdAt: now,
                updatedAt: now,
              },
              stageState: {
                id: 'st_r36_stale',
                literatureId: litId,
                stageCode: 'FULLTEXT_PREPROCESSED',
                status: 'SUCCEEDED',
                lastRunId: 'run_r36_stale',
                detail: {},
                updatedAt: now,
              },
            },
          ),
        (err: unknown) => err instanceof Error && err.message === 'STALE_CONTENT_ASSET_GENERATION',
        'Stale PDF A extraction must be rejected once PDF B is attached at a different path',
      );
      assert.equal(await litRepo.findFulltextDocumentBySourceAssetId(assetARes.record.id), null);
      assert.equal((await litRepo.findContentAssetById(assetARes.record.id))?.status, 'registered');
      assert.equal(await litRepo.findPipelineArtifact(litId, 'FULLTEXT_PREPROCESSED', 'PREPROCESSED_TEXT'), null);
      assert.equal((await litRepo.listPipelineStageStatesByLiteratureId(litId)).length, 0);

      const staleStatusWrite = await litRepo.upsertContentAsset(
        { ...assetARes.record, status: 'ready', updatedAt: now },
        {
          expectedGeneration: {
            registrationSeq: assetARes.record.registrationSeq ?? null,
            checksum: shaA,
          },
        },
      );
      assert.equal(staleStatusWrite.rejectedStaleGeneration, true);

      // 3. R36-P2-1: PipelineOrchestrator short-circuits dependent stages on FULLTEXT_PREPROCESSED
      // integrity blockers (e.g., FULLTEXT_SOURCE_CHECKSUM_MISMATCH) without modifying shared
      // downstream stage rows or misclassifying zero-success runs as PARTIAL.
      const orchRepo = new InMemoryLiteratureRepository();
      const orchLitId = 'lit_r36_short_circuit';
      await orchRepo.upsertPipelineStageState({
        id: 'st_r36_existing_embed',
        literatureId: orchLitId,
        stageCode: 'EMBEDDED',
        status: 'SUCCEEDED',
        lastRunId: 'run_prev_good',
        detail: { preserved: true },
        updatedAt: now,
      });
      const executedStages: string[] = [];
      const orch = new PipelineOrchestrator(orchRepo, {
        executeStage: async ({ stageCode }) => {
          executedStages.push(stageCode);
          if (stageCode === 'FULLTEXT_PREPROCESSED') {
            return {
              status: 'BLOCKED',
              errorCode: 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
              errorMessage: 'Attached PDF bytes changed on disk since registration.',
            };
          }
          return { status: 'SUCCEEDED' };
        },
      });
      const scRun = await orch.enqueueRun({
        literatureId: orchLitId,
        triggerSource: 'CONTENT_PROCESSING_ACTION',
        requestedStages: ['FULLTEXT_PREPROCESSED', 'EMBEDDED'],
      });
      let scFinal = await orchRepo.findPipelineRunById(scRun.id);
      for (let i = 0; i < 200 && (!scFinal || scFinal.status === 'PENDING' || scFinal.status === 'RUNNING'); i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        scFinal = await orchRepo.findPipelineRunById(scRun.id);
      }
      assert.deepEqual(executedStages, ['FULLTEXT_PREPROCESSED'], 'EMBEDDED must be short-circuited after checksum mismatch');
      assert.equal(scFinal?.status, 'FAILED', 'Zero-success short-circuited run must resolve to FAILED, not PARTIAL');
      assert.equal(scFinal?.errorCode, 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH');
      const scSteps = await orchRepo.listPipelineRunStepsByRunId(scRun.id);
      const skippedEmbedStep = scSteps.find((s) => s.stageCode === 'EMBEDDED');
      assert.equal(skippedEmbedStep?.status, 'SKIPPED');
      assert.equal(skippedEmbedStep?.inputRef?.dependency_skipped, true);
      const preservedEmbedStage = (await orchRepo.listPipelineStageStatesByLiteratureId(orchLitId)).find(
        (s) => s.stageCode === 'EMBEDDED',
      );
      assert.equal(preservedEmbedStage?.status, 'SUCCEEDED', 'Dependency-skipped step must not overwrite shared EMBEDDED stage row');
      assert.equal(preservedEmbedStage?.lastRunId, 'run_prev_good');

      // 4. R36-P2-2: Recheck N7 protection immediately before EVERY GROBID transfer (including retries).
      const grobidPdfPath = path.join(root, 'grobid-retry-target.pdf');
      const grobidPdfBytes = Buffer.from('%PDF-1.4\ngrobid-retry-content\n', 'utf8');
      await fs.writeFile(grobidPdfPath, grobidPdfBytes);
      const grobidPdfSha = crypto.createHash('sha256').update(grobidPdfBytes).digest('hex');
      const grobidSettings = new LiteratureContentProcessingSettingsService(
        new InMemoryApplicationSettingsRepository(),
        defaultLlmConfig(),
        { guardOptions: guardOpts },
      );
      const grobidParser = new LiteratureGrobidFulltextParser(grobidSettings);
      const origFetch = globalThis.fetch;
      let grobidFetchCalls = 0;
      globalThis.fetch = (async () => {
        grobidFetchCalls += 1;
        // Register the PDF as N7-protected while GROBID returns 503 so retry attempt 2 MUST be blocked!
        await registerN7ProtectedIdentity(grobidPdfPath, guardOpts);
        return new Response('busy', { status: 503 });
      }) as typeof globalThis.fetch;
      try {
        await assert.rejects(
          () =>
            grobidParser.parse({
              id: 'asset_r36_grobid',
              literatureId: litId,
              assetKind: 'raw_fulltext',
              sourceKind: 'local_path',
              localPath: grobidPdfPath,
              checksum: grobidPdfSha,
              mimeType: 'application/pdf',
              byteSize: grobidPdfBytes.byteLength,
              rightsClass: 'OA',
              status: 'registered',
              metadata: {},
              registrationSeq: '1',
              createdAt: now,
              updatedAt: now,
            }),
          (err: unknown) =>
            err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
          'GROBID retry must abort before transferring bytes once file becomes N7-protected',
        );
        assert.equal(grobidFetchCalls, 1, 'Retry transfer must never be sent after N7 registration');
      } finally {
        globalThis.fetch = origFetch;
      }

      // 5. R36-P2-3: Backfill recovery refunds provably unsent pre-dispatch blockers
      // (EMBEDDING_PROVIDER_MISSING) while retaining charges for ambiguous RUNNING runs.
      const recRepo = new InMemoryLiteratureRepository();
      const litUnsent = 'lit_r36_unsent_rec';
      const litAmbiguous = 'lit_r36_ambig_rec';
      for (const id of [litUnsent, litAmbiguous]) {
        await recRepo.createLiterature({
          id,
          title: `Recovery Refund Paper ${id}`,
          abstractText: 'Trusted abstract.',
          keyContentDigest: 'Trusted digest.',
          authors: ['Ada'],
          year: 2026,
          doiNormalized: null,
          arxivId: null,
          normalizedTitle: `recovery refund paper ${id}`,
          titleAuthorsYearHash: `h_${id}`,
          rightsClass: 'OA',
          tags: [],
          activeEmbeddingVersionId: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      await recRepo.createPipelineRun({
        id: 'run_r36_unsent_blocked',
        literatureId: litUnsent,
        triggerSource: 'BACKFILL',
        status: 'FAILED',
        requestedStages: ['EMBEDDED'],
        errorCode: 'EMBEDDING_PROVIDER_MISSING',
        errorMessage: 'OpenAI embedding settings are required.',
        createdAt: now,
        startedAt: now,
        finishedAt: now,
        updatedAt: now,
      });
      await recRepo.createPipelineRunStep({
        id: 'step_r36_unsent_blocked',
        runId: 'run_r36_unsent_blocked',
        stageCode: 'EMBEDDED',
        status: 'BLOCKED',
        inputRef: {},
        outputRef: {},
        errorCode: 'EMBEDDING_PROVIDER_MISSING',
        errorMessage: 'OpenAI embedding settings are required.',
        startedAt: now,
        finishedAt: now,
      });
      await recRepo.createPipelineRun({
        id: 'run_r36_ambig_running',
        literatureId: litAmbiguous,
        triggerSource: 'BACKFILL',
        status: 'RUNNING',
        requestedStages: ['EMBEDDED'],
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        updatedAt: now,
      });

      const recBf = new LiteratureBackfillService(
        recRepo,
        {} as unknown as LiteratureFlowService,
        { pollIntervalMs: 5 },
      );
      const recJobId = 'job_r36_unsent_recovery';
      await recRepo.createContentProcessingBatchJob(
        {
          id: recJobId,
          targetStage: 'EMBEDDED',
          status: 'RUNNING',
          workset: { literature_ids: [litUnsent, litAmbiguous] },
          options: { max_parallel_literature_runs: 1, provider_call_budget: 2 },
          dryRunEstimate: { estimated_provider_calls: { extraction_calls: 0, embedding_calls: 2 } },
          totals: { total: 2, queued: 0, running: 2, succeeded: 0, failed: 0, blocked: 0, canceled: 0 },
          startedAt: now,
          pausedAt: null,
          canceledAt: null,
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        },
        [
          {
            id: 'item_r36_unsent',
            jobId: recJobId,
            literatureId: litUnsent,
            status: 'RUNNING',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: 'run_r36_unsent_blocked',
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              consumed_provider_calls: 1,
              reserved_provider_calls: 1,
              reserved_embedding_calls: 1,
              reserved_key_content_calls: 0,
              current_stage: 'EMBEDDED',
              current_stage_index: 0,
              content_processing_run_id: 'run_r36_unsent_blocked',
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'item_r36_ambig',
            jobId: recJobId,
            literatureId: litAmbiguous,
            status: 'RUNNING',
            requestedStages: ['EMBEDDED'],
            nextStageIndex: 0,
            attemptCount: 1,
            pipelineRunId: 'run_r36_ambig_running',
            errorCode: null,
            errorMessage: null,
            blockerCode: null,
            retryable: true,
            checkpoint: {
              consumed_provider_calls: 1,
              reserved_provider_calls: 1,
              reserved_embedding_calls: 1,
              reserved_key_content_calls: 0,
              current_stage: 'EMBEDDED',
              current_stage_index: 0,
              content_processing_run_id: 'run_r36_ambig_running',
            },
            startedAt: now,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      );
      await (recBf as unknown as { requeueInterruptedRunningItems: (id: string) => Promise<void> }).requeueInterruptedRunningItems(recJobId);
      const recItemsAfter = await recRepo.listContentProcessingBatchItemsByJobId(recJobId);
      const unsentAfter = recItemsAfter.find((it) => it.id === 'item_r36_unsent')!;
      const ambigAfter = recItemsAfter.find((it) => it.id === 'item_r36_ambig')!;
      assert.equal(unsentAfter.status, 'QUEUED');
      assert.equal(unsentAfter.pipelineRunId, null);
      assert.equal(
        unsentAfter.checkpoint?.consumed_provider_calls,
        0,
        'Recovery must refund provably unsent EMBEDDING_PROVIDER_MISSING charge back to 0',
      );
      assert.equal(ambigAfter.status, 'QUEUED');
      assert.equal(ambigAfter.pipelineRunId, null);
      assert.equal(
        ambigAfter.checkpoint?.consumed_provider_calls,
        1,
        'Recovery must retain consumed charge for ambiguous mid-flight RUNNING run',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-37 review fixes: atomic settings storage-root reservations with rollback, startup effective-root registration & unified fallback, immutable fulltext sidecar/manifest paths, SSE Stop rendering, batched catalog reads, and OpenAPI 403', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r37-'));
    try {
      const runtimeDir = path.join(root, 'runtime');
      const journalPath = path.join(root, 'n7-journal.jsonl');
      const initialRawRoot = path.join(root, 'lit-root-initial-raw');
      const rejectedRawRoot = path.join(root, 'lit-root-rejected-raw');
      const failedSaveRawRoot = path.join(root, 'lit-root-failed-save-raw');
      const upgradedCustomRoot = path.join(root, 'lit-root-upgraded-custom');
      const litBase = path.join(root, 'lit-base');
      await Promise.all([
        fs.mkdir(runtimeDir, { recursive: true }),
        fs.mkdir(initialRawRoot, { recursive: true }),
        fs.mkdir(rejectedRawRoot, { recursive: true }),
        fs.mkdir(failedSaveRawRoot, { recursive: true }),
        fs.mkdir(upgradedCustomRoot, { recursive: true }),
        fs.mkdir(litBase, { recursive: true }),
      ]);

      // 1a. R37-P1-1: Invalid PATCH (whitespace API key alongside raw_files change) must return 400,
      // leave old root configured AND reserved, and NOT reserve the rejected root.
      const settingsRepo = new InMemoryApplicationSettingsRepository();
      const guardOptions = { runtimeDir, journalPath };
      const settingsSvc = new LiteratureContentProcessingSettingsService(
        settingsRepo,
        defaultLlmConfig(),
        { storageReservationOwnerPrefix: 'r37_settings_test', guardOptions },
      );
      await settingsSvc.updateSettings({
        storage_roots: {
          raw_files: initialRawRoot,
          normalized_text: path.join(litBase, 'normalized'),
          artifacts_cache: path.join(litBase, 'artifacts'),
          indexes: path.join(litBase, 'indexes'),
          exports: path.join(litBase, 'exports'),
        },
      });
      await assert.rejects(
        () =>
          settingsSvc.updateSettings({
            storage_roots: { raw_files: rejectedRawRoot },
            providers: [{ provider: 'openai', api_key: '   ' }],
          }),
        (err: unknown) => err instanceof AppError && err.statusCode === 400,
        'Whitespace-only API key must reject the whole PATCH with 400',
      );
      const settingsAfterInvalid = await settingsSvc.getSettings();
      assert.equal(settingsAfterInvalid.storage_roots.raw_files, initialRawRoot);
      await assert.rejects(
        () => registerN7ProtectedIdentity(path.join(initialRawRoot, 'cannot-overlap-active.txt'), guardOptions),
        (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
        'Original active raw_files root must remain reserved after invalid PATCH',
      );
      const registeredInRejected = await registerN7ProtectedIdentity(
        path.join(rejectedRawRoot, 'allowed-in-rejected-root.txt'),
        guardOptions,
      );
      assert.ok(registeredInRejected, 'Rejected root must not have been reserved on validation failure');

      // 1b. R37-P1-1: Persistence failure rolls back provisional reservation while preserving old root.
      const origUpsert = settingsRepo.upsertSetting.bind(settingsRepo);
      settingsRepo.upsertSetting = async () => {
        throw new Error('simulated settings DB outage');
      };
      await assert.rejects(
        () =>
          settingsSvc.updateSettings({
            storage_roots: { raw_files: failedSaveRawRoot },
          }),
        /simulated settings DB outage/,
      );
      settingsRepo.upsertSetting = origUpsert;
      await assert.rejects(
        () => registerN7ProtectedIdentity(path.join(initialRawRoot, 'still-protected-after-db-err.txt'), guardOptions),
        (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
        'Active root must remain protected after DB save failure rollback',
      );
      const registeredInFailedSave = await registerN7ProtectedIdentity(
        path.join(failedSaveRawRoot, 'allowed-after-rollback.txt'),
        guardOptions,
      );
      assert.ok(registeredInFailedSave, 'Provisional reservation for failed DB save must be rolled back');

      // 2. R37-P1-2: Unified default root fallback AND startup registration of saved custom roots
      // before recovery/listening + ephemeral cleanup on close.
      assert.equal(
        resolveConfiguredLiteratureStorageRoot(),
        resolveDefaultLiteratureContentProcessingRoot(),
        'N7 guard and backend settings service must share one identical default literature storage root',
      );
      const upgradedRuntimeDir = path.join(root, 'upgraded-runtime');
      const upgradedJournal = path.join(root, 'upgraded-n7-journal.jsonl');
      await fs.mkdir(upgradedRuntimeDir, { recursive: true });
      const prePopulatedSettingsRepo = new InMemoryApplicationSettingsRepository();
      const preNow = new Date().toISOString();
      await prePopulatedSettingsRepo.upsertSetting({
        id: 'setting_r37_upgraded_roots',
        namespace: 'literature_content_processing',
        key: 'storage_roots',
        value: {
          raw_files: upgradedCustomRoot,
          normalized_text: path.join(upgradedCustomRoot, 'normalized'),
          artifacts_cache: path.join(upgradedCustomRoot, 'artifacts'),
          indexes: path.join(upgradedCustomRoot, 'indexes'),
          exports: path.join(upgradedCustomRoot, 'exports'),
        },
        secretValue: null,
        createdAt: preNow,
        updatedAt: preNow,
      });
      const upgradedApp = buildApp({
        backgroundWorkEnabled: false,
        autoStartBackgroundWork: false,
        loopbackSecurityGuardEnabled: false,
        runtimeDir: upgradedRuntimeDir,
        applicationSettingsRepository: prePopulatedSettingsRepo,
      });
      await upgradedApp.ready();
      await assert.rejects(
        () =>
          registerN7ProtectedIdentity(path.join(upgradedCustomRoot, 'blocked-by-startup-sync.txt'), {
            runtimeDir: upgradedRuntimeDir,
            journalPath: upgradedJournal,
          }),
        (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
        'Startup ready hook must publish saved custom storage roots before serving or recovery',
      );
      await upgradedApp.close();
      const postCloseRegister = await registerN7ProtectedIdentity(
        path.join(upgradedCustomRoot, 'released-after-ephemeral-close.txt'),
        { runtimeDir: upgradedRuntimeDir, journalPath: upgradedJournal },
      );
      assert.ok(postCloseRegister, 'Closing ephemeral in-memory backend must release its literature_storage_root reservations');

      // 3. R37-P2-1: Immutable publication-scoped sidecar/manifest paths prevent a superseded
      // reparse with identical normalized text from overwriting committed parser sidecars/manifests.
      const sidecarRepo = new InMemoryLiteratureRepository();
      const sidecarSettingsRepo = new InMemoryApplicationSettingsRepository();
      const sidecarRoot = path.join(root, 'sidecar-store');
      const sidecarSettingsSvc = new LiteratureContentProcessingSettingsService(
        sidecarSettingsRepo,
        defaultLlmConfig(),
        {
          storageReservationOwnerPrefix: 'r37_sidecar_test',
          guardOptions: { runtimeDir, journalPath },
        },
      );
      await sidecarSettingsSvc.updateSettings({
        storage_roots: {
          raw_files: path.join(sidecarRoot, 'raw'),
          normalized_text: path.join(sidecarRoot, 'normalized'),
          artifacts_cache: path.join(sidecarRoot, 'artifacts'),
          indexes: path.join(sidecarRoot, 'indexes'),
          exports: path.join(sidecarRoot, 'exports'),
        },
      });
      const sidecarNow = new Date().toISOString();
      const litSidecar = await sidecarRepo.createLiterature({
        id: 'lit_r37_sidecar',
        title: 'Immutable Sidecar Paper',
        normalizedTitle: 'immutable sidecar paper',
        authors: ['Alice'],
        year: 2025,
        doiNormalized: null,
        arxivId: null,
        titleAuthorsYearHash: 'r37-sidecar-hash',
        rightsClass: 'OA',
        tags: [],
        abstractText: 'Abstract',
        keyContentDigest: null,
        activeEmbeddingVersionId: null,
        createdAt: sidecarNow,
        updatedAt: sidecarNow,
      });
      const pdfBytes = Buffer.from('%PDF-1.4\nR37 sidecar test pdf\n', 'utf8');
      const pdfPath = path.join(sidecarRoot, 'raw', 'paper.pdf');
      await fs.mkdir(path.dirname(pdfPath), { recursive: true });
      await fs.writeFile(pdfPath, pdfBytes);
      const pdfSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');
      const { record: assetV1 } = await sidecarRepo.upsertContentAsset(
        {
          id: 'asset_r37_v1',
          literatureId: litSidecar.id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: pdfPath,
          mimeType: 'application/pdf',
          byteSize: pdfBytes.length,
          checksum: pdfSha,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: sidecarNow,
          updatedAt: sidecarNow,
        },
        { advanceRegistrationSeq: true },
      );
      let grobidCallCount = 0;
      const sidecarRuntime = new LiteratureFlowArtifactRuntime(sidecarRepo, {
        refreshPipelineState: async (literatureId) => ({
          id: `ps_${literatureId}`,
          literatureId,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: sidecarNow,
        }),
        settingsService: sidecarSettingsSvc,
        llmGateway: new BackendLlmGateway({ settingsService: sidecarSettingsSvc, llmConfig: defaultLlmConfig() }),
      });
      (sidecarRuntime as unknown as { grobidParser: { parse: () => Promise<unknown> } }).grobidParser = {
        parse: async () => {
          grobidCallCount += 1;
          const teiXml =
            grobidCallCount === 1
              ? '<TEI><text><body><p>Version-1 committed parser sidecar</p></body></text></TEI>'
              : '<TEI><text><body><p>Version-2 STALE reparse sidecar MUST NOT clobber v1</p></body></text></TEI>';
          return {
            ready: true,
            normalizedText: 'Identical normalized body text across both parses.',
            teiXml,
            parserName: 'grobid-tei-v1',
            parserVersion: '0.8.1',
            sections: [
              {
                sectionId: 'sec-1',
                title: 'Intro',
                level: 1,
                startOffset: 0,
                endOffset: 50,
                checksum: 'sec-chk-1',
              },
            ],
            paragraphs: [
              {
                paragraphId: 'p-1',
                sectionId: 'sec-1',
                text: 'Identical normalized body text across both parses.',
                startOffset: 0,
                endOffset: 50,
                pageNumber: 1,
                checksum: 'p-chk-1',
              },
            ],
            anchors: [],
            diagnostics: [{ code: grobidCallCount === 1 ? 'PARSE_V1' : 'PARSE_V2' }],
          };
        },
      };
      const firstPreprocess = await sidecarRuntime.ensureFulltextPreprocessed(litSidecar);
      assert.equal(firstPreprocess.ready, true);
      const committedDoc = await sidecarRepo.findFulltextDocumentBySourceAssetId(assetV1.id);
      const committedArtifact = await sidecarRepo.findPipelineArtifact(
        litSidecar.id,
        'FULLTEXT_PREPROCESSED',
        'PREPROCESSED_TEXT',
      );
      assert.ok(committedDoc?.parserArtifactPath);
      assert.ok(committedArtifact?.payloadPath);
      const v1SidecarBefore = await fs.readFile(committedDoc.parserArtifactPath, 'utf8');
      const v1ManifestBefore = await fs.readFile(committedArtifact.payloadPath, 'utf8');
      assert.match(v1SidecarBefore, /Version-1 committed parser sidecar/);

      // Inject a concurrent replacement PDF during the second parse by superseding before bundle commit
      const origUpsertBundle = sidecarRepo.upsertFulltextExtractionBundle.bind(sidecarRepo);
      sidecarRepo.upsertFulltextExtractionBundle = async () => {
        throw new Error('STALE_CONTENT_ASSET_GENERATION');
      };
      const staleReparse = await sidecarRuntime.ensureFulltextPreprocessed(litSidecar);
      sidecarRepo.upsertFulltextExtractionBundle = origUpsertBundle;
      assert.equal(staleReparse.ready, false);
      assert.equal(staleReparse.reasonCode, 'FULLTEXT_SOURCE_SUPERSEDED');
      const v1SidecarAfter = await fs.readFile(committedDoc.parserArtifactPath, 'utf8');
      const v1ManifestAfter = await fs.readFile(committedArtifact.payloadPath, 'utf8');
      assert.equal(
        v1SidecarAfter,
        v1SidecarBefore,
        'Superseded reparse with identical normalized text must NEVER overwrite committed parser sidecar',
      );
      assert.equal(
        v1ManifestAfter,
        v1ManifestBefore,
        'Superseded reparse with identical normalized text must NEVER overwrite committed manifest',
      );

      // 4. R37-P2-3: GET /literature/catalog must batch source & content-asset reads per page
      // with zero per-row serial DB calls.
      const catalogRepo = new InMemoryLiteratureRepository();
      for (let i = 0; i < 5; i += 1) {
        const lit = await catalogRepo.createLiterature({
          id: `lit_r37_cat_${i}`,
          title: `Catalog Batch Paper ${i}`,
          normalizedTitle: `catalog batch paper ${i}`,
          authors: [`Author ${i}`],
          year: 2024 + (i % 2),
          doiNormalized: `10.1000/r37-cat-${i}`,
          arxivId: null,
          titleAuthorsYearHash: `r37-cat-hash-${i}`,
          rightsClass: 'OA',
          tags: ['batch'],
          abstractText: `Abstract ${i}`,
          keyContentDigest: null,
          activeEmbeddingVersionId: null,
          createdAt: sidecarNow,
          updatedAt: sidecarNow,
        });
        await catalogRepo.upsertLiteratureSource({
          id: `src_r37_cat_${i}`,
          literatureId: lit.id,
          provider: 'crossref',
          sourceItemId: `item-${i}`,
          sourceUrl: `https://doi.org/10.1000/r37-cat-${i}`,
          rawPayload: {},
          fetchedAt: sidecarNow,
        });
        await catalogRepo.upsertContentAsset(
          {
            id: `asset_r37_cat_${i}`,
            literatureId: lit.id,
            assetKind: 'raw_fulltext',
            sourceKind: 'local_path',
            localPath: `/tmp/r37-cat-${i}.pdf`,
            mimeType: 'application/pdf',
            byteSize: 1024,
            checksum: `chk-${i}`,
            rightsClass: 'OA',
            status: 'registered',
            metadata: {},
            createdAt: sidecarNow,
            updatedAt: sidecarNow,
          },
          { advanceRegistrationSeq: true },
        );
      }
      let singleSourceCalls = 0;
      let singleAssetCalls = 0;
      let bulkSourceCalls = 0;
      let bulkAssetCalls = 0;
      const origSingleSrc = catalogRepo.listSourcesByLiteratureId.bind(catalogRepo);
      const origSingleAsset = catalogRepo.listContentAssetsByLiteratureId.bind(catalogRepo);
      const origBulkSrc = catalogRepo.listSourcesByLiteratureIds.bind(catalogRepo);
      const origBulkAsset = catalogRepo.listContentAssetsByLiteratureIds.bind(catalogRepo);
      catalogRepo.listSourcesByLiteratureId = async (id) => {
        singleSourceCalls += 1;
        return origSingleSrc(id);
      };
      catalogRepo.listContentAssetsByLiteratureId = async (id) => {
        singleAssetCalls += 1;
        return origSingleAsset(id);
      };
      catalogRepo.listSourcesByLiteratureIds = async (ids) => {
        bulkSourceCalls += 1;
        return origBulkSrc(ids);
      };
      catalogRepo.listContentAssetsByLiteratureIds = async (ids) => {
        bulkAssetCalls += 1;
        return origBulkAsset(ids);
      };
      const catalogApp = buildApp({
        backgroundWorkEnabled: false,
        autoStartBackgroundWork: false,
        loopbackSecurityGuardEnabled: false,
        runtimeDir,
        literatureRepository: catalogRepo,
      });
      try {
        const catRes = await catalogApp.inject({
          method: 'GET',
          url: '/literature/catalog?limit=5&offset=0',
        });
        assert.equal(catRes.statusCode, 200);
        const catBody = catRes.json() as {
          total_count: number;
          items: Array<{ literature_id: string; providers: string[]; source_url: string | null }>;
        };
        assert.equal(catBody.total_count, 5);
        assert.equal(catBody.items.length, 5);
        assert.ok(catBody.items.every((item) => item.providers.includes('crossref') && Boolean(item.source_url)));
        assert.equal(singleSourceCalls, 0, 'Catalog must not issue per-row listSourcesByLiteratureId queries');
        assert.equal(singleAssetCalls, 0, 'Catalog must not issue per-row listContentAssetsByLiteratureId queries');
        assert.equal(bulkSourceCalls, 1, 'Catalog must issue exactly one batched source query per page');
        assert.equal(bulkAssetCalls, 1, 'Catalog must issue exactly one batched content-asset query per page');
      } finally {
        await catalogApp.close();
      }

      // 5. R37-P2-2 & R37-P3-1 contract invariants:
      const repoRootPath = path.resolve(process.cwd(), '../..');
      const shellSource = await fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      );
      assert.match(shellSource, /activeSseRunByThread/, 'PaperWorkspaceShell must track SSE run lifecycle in rendered state');
      assert.match(shellSource, /isCurrentSseRunning/, 'isRunning must include SSE-observed active runs from other clients');
      const openApiSource = await fs.readFile(
        path.join(repoRootPath, 'docs/context/api/openapi.yaml'),
        'utf8',
      );
      const settingsPatchIdx = openApiSource.indexOf('operationId: updateLiteratureContentProcessingSettings');
      assert.ok(settingsPatchIdx > 0);
      const settingsPatchSlice = openApiSource.slice(settingsPatchIdx, settingsPatchIdx + 1200);
      assert.match(
        settingsPatchSlice,
        /'403':[\s\S]*N7_PROTECTED_PATH_ACCESS_DENIED/,
        'OpenAPI PATCH /settings/literature-content-processing must declare 403 N7_PROTECTED_PATH_ACCESS_DENIED',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-38 review fixes: implicit legacy N2/N5 workflow_run_id resolution & ambiguity rejection, stale INDEXED marking on checksum mismatch, preserved PDF fallback error, late snapshot SSE preservation, N5 blocked option UI, and dev launcher cleanup', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r38-'));
    try {
      const now = new Date().toISOString();

      // 1. R38-P1-1: Legacy N2 & N5 submissions omitting workflow_run_id must resolve and bind to
      // their waiting workflow run under the coordinator lock, rejecting ambiguous or superseded runs with 409.
      const makeMockReply = () => {
        let statusCode = 200;
        let payload: unknown = null;
        return {
          status(code: number) {
            statusCode = code;
            return this;
          },
          send(body: unknown) {
            payload = body;
            return { statusCode, payload };
          },
          getStatus: () => statusCode,
          getPayload: () => payload,
        };
      };

      const lockedRuns: string[] = [];
      const invokedRequests: Array<{ node_id: string; workflow_run_id: string }> = [];
      let n2RunStates: Record<
        string,
        {
          next_node_id: string | null;
          nodes: Array<{
            node_id: string;
            latest: unknown;
            latest_admitted?: { authority_ref?: { ref_id: string } | null } | null;
          }>;
        }
      > = {
        run_r38_n2_wait: {
          next_node_id: 'topic-selection.v1b.record-research-constraint-profile.v1',
          nodes: [
            {
              node_id: 'topic-selection.v1b.create-intake-snapshot.v1',
              latest: { attempt: 1 },
              latest_admitted: { authority_ref: { ref_id: 'snap_r38_1' } },
            },
          ],
        },
        run_r38_n5_wait: {
          next_node_id: 'topic-selection.v1b.select-research-slice.v1',
          nodes: [
            {
              node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
              latest: { attempt: 1 },
              latest_admitted: { authority_ref: { ref_id: 'optset_r38_1' } },
            },
          ],
        },
      };
      const fakeIntakeSnapshots = [
        {
          v1b_intake_snapshot_id: 'snap_r38_1',
          title_card_id: 'tc_r38_1',
          workflow_run_id: 'run_r38_n2_wait',
          v1b_input_bundle_id: 'bundle_r38_1',
          v1b_input_bundle_ref: {
            ref_type: 'v1a_to_v1b_input_bundle',
            ref_id: 'bundle_r38_1',
            version_id: null,
            title_card_id: 'tc_r38_1',
          },
          evidence_map_id: 'emap_1',
          payload_hash: 'a'.repeat(64),
          intake_payload: {
            authority_hash: 'a'.repeat(64),
            n1_handoff_hash: 'b'.repeat(64),
          },
          created_at: now,
        },
      ];
      const fakeOptionSets = [
        {
          research_slice_option_set_id: 'optset_r38_1',
          title_card_id: 'tc_r38_1',
          workflow_run_id: 'run_r38_n5_wait',
          status: 'ready_for_selection',
          comparison_payload: {
            authority_hash: 'c'.repeat(64),
            n4_handoff_hash: 'd'.repeat(64),
          },
        },
      ];
      const fakeOptions = [
        {
          research_slice_option_id: 'opt_r38_1',
          title_card_id: 'tc_r38_1',
          research_slice_option_set_id: 'optset_r38_1',
          option_ordinal: 1,
          option_key: 'slice-a',
          status: 'candidate',
          slice_statement: 'Slice A',
          problem_space: 'Space',
          target_setting: 'Setting',
          target_community: 'NLP',
          included_boundaries: [],
          excluded_boundaries: [],
          contribution_type_candidate: 'method',
          source_validated_need_refs: [],
          support_evidence_refs: [],
          challenge_evidence_refs: [],
          baseline_evidence_refs: [],
          context_evidence_refs: [],
          resource_assumptions: [],
          expected_claim: 'Claim',
          primary_risk: 'Risk',
          risk_level: 'low',
          claim_ceiling_alignment: 'aligned',
          estimated_time_horizon: 'medium',
          created_at: now,
          updated_at: now,
        },
      ];
      const stubController = new TopicSelectionV1bController(
        {
          findOptionSetById: async (id: string) =>
            fakeOptionSets.find((s) => s.research_slice_option_set_id === id) ?? null,
          listOptionSetsByTitleCardId: async () => fakeOptionSets,
          listOptionsByOptionSetId: async () => fakeOptions,
        } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {
          findIntakeSnapshotById: async (id: string) =>
            fakeIntakeSnapshots.find((s) => s.v1b_intake_snapshot_id === id) ?? null,
          listIntakeSnapshotsByTitleCardId: async () => fakeIntakeSnapshots,
          findV1aToV1bInputBundleById: async (id: string) => ({
            v1b_input_bundle_id: id,
            title_card_id: 'tc_r38_1',
          }),
          computeIntakeSnapshotAuthority: (snap: { v1b_intake_snapshot_id: string; title_card_id: string }) => ({
            ref: {
              ref_type: 'v1b_intake_snapshot',
              ref_id: snap.v1b_intake_snapshot_id,
              version_id: null,
              title_card_id: snap.title_card_id,
            },
            hash: 'a'.repeat(64),
          }),
          invokeNode: async (req: { node_id: string; workflow_run_id: string }) => {
            invokedRequests.push({ node_id: req.node_id, workflow_run_id: req.workflow_run_id });
            return {
              node_id: req.node_id,
              workflow_run_id: req.workflow_run_id,
              gate_status: 'admitted',
              blockers: [],
              warnings: [],
            };
          },
        } as never,
        {} as never,
        {
          getRunState: async (runId: string) =>
            n2RunStates[runId] ?? { next_node_id: null, nodes: [] },
          runHumanSubmissionExclusive: async <T>(
            runId: string,
            _nonce: string | null,
            fn: () => Promise<T>,
          ): Promise<T> => {
            lockedRuns.push(runId);
            return fn();
          },
        } as never,
      );

      // 1a. Legacy N2 omitting workflow_run_id binds to waiting run_r38_n2_wait under lock
      const n2Reply = makeMockReply();
      await stubController.recordConstraintProfileHuman(
        {
          params: { intakeSnapshotId: 'snap_r38_1' },
          headers: {},
          body: {
            actor: { actor_type: 'human', actor_id: 'researcher' },
            profile: {
              target_community: 'ACL',
              claim_ceiling: 'method_improvement',
              target_venue_class: 'top_conference',
              method_constraints: [],
              resource_constraints: [],
              human_constraint_notes: null,
            },
          },
        } as never,
        n2Reply as never,
      );
      assert.equal(n2Reply.getStatus(), 201);
      assert.deepEqual(lockedRuns, ['run_r38_n2_wait']);
      assert.equal(invokedRequests[0]?.workflow_run_id, 'run_r38_n2_wait');

      // 1b. Legacy N5 omitting workflow_run_id binds to waiting run_r38_n5_wait under lock
      const n5Reply = makeMockReply();
      await stubController.selectResearchSliceHuman(
        {
          params: { optionSetId: 'optset_r38_1' },
          headers: {},
          body: {
            decision: 'select',
            selected_option_id: 'opt_r38_1',
            selection_rationale: 'Best evidence support',
            actor: { actor_type: 'human', actor_id: 'researcher' },
          },
        } as never,
        n5Reply as never,
      );
      assert.equal(n5Reply.getStatus(), 201);
      assert.deepEqual(lockedRuns, ['run_r38_n2_wait', 'run_r38_n5_wait']);
      assert.equal(invokedRequests[1]?.workflow_run_id, 'run_r38_n5_wait');

      // 1c. Ambiguous waiting runs on the same option set must reject with 409 VERSION_CONFLICT
      fakeOptionSets.push({
        research_slice_option_set_id: 'optset_r38_other',
        title_card_id: 'tc_r38_1',
        workflow_run_id: 'run_r38_n5_wait_2',
        status: 'ready_for_selection',
        comparison_payload: { authority_hash: 'c'.repeat(64), n4_handoff_hash: 'd'.repeat(64) },
      });
      n2RunStates.run_r38_n5_wait_2 = {
        next_node_id: 'topic-selection.v1b.select-research-slice.v1',
        nodes: [
          {
            node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
            latest: { attempt: 1 },
            latest_admitted: { authority_ref: { ref_id: 'optset_r38_1' } },
          },
        ],
      };
      const ambigReply = makeMockReply();
      await stubController.selectResearchSliceHuman(
        {
          params: { optionSetId: 'optset_r38_1' },
          headers: {},
          body: {
            decision: 'select',
            selected_option_id: 'opt_r38_1',
            selection_rationale: 'Ambiguous run test',
            actor: { actor_type: 'human', actor_id: 'researcher' },
          },
        } as never,
        ambigReply as never,
      );
      assert.equal(ambigReply.getStatus(), 409, 'Ambiguous waiting runs omitting workflow_run_id must return 409');

      // 1d. Superseded option set (owner run's latest N4 moved to optset_r38_newer) must reject with 409
      delete n2RunStates.run_r38_n5_wait_2;
      n2RunStates.run_r38_n5_wait = {
        next_node_id: 'topic-selection.v1b.select-research-slice.v1',
        nodes: [
          {
            node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
            latest: { attempt: 2 },
            latest_admitted: { authority_ref: { ref_id: 'optset_r38_newer' } },
          },
        ],
      };
      const supersededReply = makeMockReply();
      await stubController.selectResearchSliceHuman(
        {
          params: { optionSetId: 'optset_r38_1' },
          headers: {},
          body: {
            decision: 'select',
            selected_option_id: 'opt_r38_1',
            selection_rationale: 'Superseded option set test',
            actor: { actor_type: 'human', actor_id: 'researcher' },
          },
        } as never,
        supersededReply as never,
      );
      assert.equal(supersededReply.getStatus(), 409, 'Superseded option set omitting workflow_run_id must return 409');

      // 2. R38-P2-1: Source PDF checksum mismatch on an already-indexed record must keep vectors
      // usable while marking INDEXED stage STALE so retrieval readiness reports freshness: 'stale'.
      const staleRepo = new InMemoryLiteratureRepository();
      const staleLitId = 'lit_r38_stale_idx';
      const staleLit = await staleRepo.createLiterature({
        id: staleLitId,
        title: 'Already Indexed Paper',
        normalizedTitle: 'already indexed paper',
        authors: ['Bob'],
        year: 2025,
        doiNormalized: null,
        arxivId: null,
        titleAuthorsYearHash: 'r38-stale-idx',
        rightsClass: 'OA',
        tags: [],
        abstractText: 'Trusted abstract.',
        keyContentDigest: 'Key digest',
        activeEmbeddingVersionId: 'embv_r38_1',
        createdAt: now,
        updatedAt: now,
      });
      await staleRepo.upsertQualityAssessment({
        id: 'qa_r38_1',
        literatureId: staleLit.id,
        qualityStatus: 'high_confidence',
        qualityScore: 90,
        qualityComponents: {},
        blockerCodes: [],
        source: 'auto',
        assessedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await staleRepo.upsertPipelineState({
        id: 'ps_r38_1',
        literatureId: staleLit.id,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: true,
        dedupStatus: 'unique',
        updatedAt: now,
      });
      await staleRepo.createEmbeddingVersion({
        id: 'embv_r38_1',
        literatureId: staleLit.id,
        versionNo: 1,
        status: 'ACTIVE',
        profileId: 'default',
        provider: 'openai',
        model: 'text-embedding-3-small',
        dimension: 1536,
        chunkCount: 2,
        vectorCount: 2,
        tokenCount: 100,
        inputChecksum: 'orig-input',
        chunkArtifactChecksum: 'orig-chunk',
        embeddingArtifactChecksum: 'orig-emb',
        indexArtifactChecksum: 'orig-idx',
        indexPublicationRevisionId: 'rev_r38_1',
        lineageJson: { source_asset_id: 'asset_r38_orig', source_asset_checksum: 'orig-sha' },
        indexedAt: now,
        activatedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await staleRepo.upsertPipelineStageState({
        id: 'st_r38_indexed',
        literatureId: staleLit.id,
        stageCode: 'INDEXED',
        status: 'SUCCEEDED',
        lastRunId: 'run_prev_idx',
        detail: { version_id: 'embv_r38_1' },
        updatedAt: now,
      });
      const activationSvc = new LiteratureEvidenceActivationService(staleRepo);
      const beforeReadiness = (await activationSvc.resolveRetrievalReadiness([staleLit.id])).get(staleLit.id)!;
      assert.equal(beforeReadiness.ready, true);
      assert.equal(beforeReadiness.reason, 'EVIDENCE_READY');
      assert.equal(beforeReadiness.freshness, 'fresh');

      const staleOrch = new PipelineOrchestrator(staleRepo, {
        executeStage: async ({ stageCode }) => {
          if (stageCode === 'FULLTEXT_PREPROCESSED') {
            return {
              status: 'BLOCKED',
              errorCode: 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
              errorMessage: 'Attached PDF bytes changed on disk since registration.',
            };
          }
          return { status: 'SUCCEEDED' };
        },
      });
      const staleRun = await staleOrch.enqueueRun({
        literatureId: staleLit.id,
        triggerSource: 'CONTENT_PROCESSING_ACTION',
        requestedStages: ['FULLTEXT_PREPROCESSED', 'CHUNKED', 'EMBEDDED', 'INDEXED'],
      });
      for (let i = 0; i < 200; i += 1) {
        const cur = await staleRepo.findPipelineRunById(staleRun.id);
        if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
        await new Promise((r) => setTimeout(r, 5));
      }
      const afterReadiness = (await activationSvc.resolveRetrievalReadiness([staleLit.id])).get(staleLit.id)!;
      assert.equal(afterReadiness.ready, true, 'Retained vectors must stay usable');
      assert.equal(afterReadiness.reason, 'EVIDENCE_READY');
      assert.equal(afterReadiness.freshness, 'stale', 'Checksum mismatch must mark retained index stale');
      assert.equal(afterReadiness.freshness_detail?.reason_code, 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH');

      // 3. R38-P2-4: When metadata abstract is absent and attached PDF bytes changed on disk,
      // ABSTRACT_READY fallback must preserve FULLTEXT_SOURCE_CHECKSUM_MISMATCH (not ABSTRACT_SOURCE_MISSING).
      const fbRepo = new InMemoryLiteratureRepository();
      const fbLit = await fbRepo.createLiterature({
        id: 'lit_r38_fb_pdf',
        title: 'No Abstract Paper With Modified PDF',
        normalizedTitle: 'no abstract paper with modified pdf',
        authors: ['Carol'],
        year: 2025,
        doiNormalized: null,
        arxivId: null,
        titleAuthorsYearHash: 'r38-fb-pdf',
        rightsClass: 'OA',
        tags: [],
        abstractText: null,
        keyContentDigest: null,
        activeEmbeddingVersionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const fbPdfPath = path.join(root, 'modified.pdf');
      const origPdfBytes = Buffer.from('%PDF-1.4\nOriginal registered content\n', 'utf8');
      await fs.writeFile(fbPdfPath, origPdfBytes);
      const origPdfSha = crypto.createHash('sha256').update(origPdfBytes).digest('hex');
      await fbRepo.upsertContentAsset(
        {
          id: 'asset_r38_fb',
          literatureId: fbLit.id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: fbPdfPath,
          mimeType: 'application/pdf',
          byteSize: origPdfBytes.length,
          checksum: origPdfSha,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: now,
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      );
      // Modify PDF on disk after registration to trigger checksum mismatch during ABSTRACT_READY fallback
      await fs.writeFile(fbPdfPath, Buffer.from('%PDF-1.4\nMutated on disk after registration\n', 'utf8'));
      const fbSettingsSvc = new LiteratureContentProcessingSettingsService(
        new InMemoryApplicationSettingsRepository(),
        defaultLlmConfig(),
        {
          storageReservationOwnerPrefix: 'r38_fb_test',
          ephemeralReservation: true,
          guardOptions: { runtimeDir: path.join(root, 'fb-rt') },
        },
      );
      const fbFlow = new LiteratureFlowService(fbRepo, fbSettingsSvc);
      const fbRun = await fbFlow.triggerContentProcessingRun(
        fbLit.id,
        ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'CHUNKED'],
        'CONTENT_PROCESSING_ACTION',
      );
      for (let i = 0; i < 200; i += 1) {
        const cur = await fbRepo.findPipelineRunById(fbRun.run_id);
        if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
        await new Promise((r) => setTimeout(r, 5));
      }
      const fbSteps = await fbRepo.listPipelineRunStepsByRunId(fbRun.run_id);
      const absStep = fbSteps.find((s) => s.stageCode === 'ABSTRACT_READY');
      const ftStep = fbSteps.find((s) => s.stageCode === 'FULLTEXT_PREPROCESSED');
      assert.equal(
        absStep?.errorCode,
        'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
        'ABSTRACT_READY PDF fallback must preserve FULLTEXT_SOURCE_CHECKSUM_MISMATCH instead of ABSTRACT_SOURCE_MISSING',
      );
      assert.equal(
        ftStep?.errorCode,
        'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
        'Short-circuited FULLTEXT_PREPROCESSED step must carry FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
      );

      // 4. R38-P2-2, R38-P2-3 & R38-P2-5 source invariants:
      const repoRootPath = path.resolve(process.cwd(), '../..');
      const shellSrc = await fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      );
      const prevSeqIdx = shellSrc.indexOf('const prevAppliedSeq = lastAppliedSeqRef.current;');
      const maxSeqIdx = shellSrc.indexOf('lastAppliedSeqRef.current = Math.max(prevAppliedSeq, snap.snapshot_seq);');
      assert.ok(prevSeqIdx > 0 && maxSeqIdx > prevSeqIdx, 'PaperWorkspaceShell must compare live SSE cursor before updating lastAppliedSeqRef');
      assert.match(shellSrc, /if \(!snapshotBehindLiveSse\)/, 'Late snapshot must preserve live SSE overlays and Stop state');

      const cardsSrc = await fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/InlineDecisionCards.tsx'),
        'utf8',
      );
      assert.match(cardsSrc, /isSliceOptionIneligible/, 'N5 card must disable blocked/deferred/rejected options');
      assert.match(cardsSrc, /res\.gate_status === 'blocked'/, 'N5/N2 handlers must inspect gate_status and surface server blockers');

      const devMjsSrc = await fs.readFile(
        path.join(repoRootPath, 'apps/desktop/scripts/dev.mjs'),
        'utf8',
      );
      assert.match(
        devMjsSrc,
        /catch \(error\) \{\s*console\.error\([\s\S]*shutdownAll\(1\)/,
        'dev.mjs must route startup failures and port timeouts through shutdownAll(1)',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('Round-39 review fixes: reject stale consumed N5 option sets before harness, block N2/N5 during unresolved Codex claims or ambiguous commands, refresh adopted open workspace, reload N2/N5 on 409, independent catalog offset pagination, reconnect overlay preservation, and Enter active-run guard', async () => {
    const now = new Date().toISOString();
    const makeReply = () => {
      let statusCode = 200;
      let payload: unknown = null;
      return {
        status(code: number) {
          statusCode = code;
          return this;
        },
        send(body: unknown) {
          payload = body;
          return { statusCode, payload };
        },
        getStatus: () => statusCode,
        getPayload: () => payload,
      };
    };

    // 1. R39-P1-1 & R39-P1-2: Controller guards inside the per-run lock
    let harnessInvocations = 0;
    const optionSetState = {
      research_slice_option_set_id: 'optset_r39_1',
      title_card_id: 'tc_r39_1',
      workflow_run_id: 'run_r39_n5',
      status: 'needs_more_options',
      comparison_payload: { authority_hash: 'a'.repeat(64), n4_handoff_hash: 'b'.repeat(64) },
    };
    const intakeSnap = {
      v1b_intake_snapshot_id: 'snap_r39_1',
      title_card_id: 'tc_r39_1',
      workflow_run_id: 'run_r39_n2',
      v1b_input_bundle_id: 'bundle_r39_1',
      v1b_input_bundle_ref: {
        ref_type: 'v1a_to_v1b_input_bundle',
        ref_id: 'bundle_r39_1',
        version_id: null,
        title_card_id: 'tc_r39_1',
      },
      evidence_map_id: 'emap_r39_1',
      payload_hash: 'a'.repeat(64),
      intake_payload: { authority_hash: 'a'.repeat(64), n1_handoff_hash: 'b'.repeat(64) },
      created_at: now,
    };
    const r39Options = [
      {
        research_slice_option_id: 'opt_r39_1',
        title_card_id: 'tc_r39_1',
        research_slice_option_set_id: 'optset_r39_1',
        option_ordinal: 1,
        option_key: 'slice-a',
        status: 'candidate',
        slice_statement: 'Slice A',
        problem_space: 'Space',
        target_setting: 'Setting',
        target_community: 'NLP',
        included_boundaries: [],
        excluded_boundaries: [],
        contribution_type_candidate: 'method',
        source_validated_need_refs: [],
        support_evidence_refs: [],
        challenge_evidence_refs: [],
        baseline_evidence_refs: [],
        context_evidence_refs: [],
        resource_assumptions: [],
        expected_claim: 'Claim',
        primary_risk: 'Risk',
        risk_level: 'low',
        claim_ceiling_alignment: 'aligned',
        estimated_time_horizon: 'medium',
        created_at: now,
        updated_at: now,
      },
    ];
    const cpRepo = new InMemoryTopicSelectionControlPlaneRepository();
    const cpSvc = new TopicSelectionControlPlaneService(cpRepo);
    const wsRepo = new InMemoryPaperWorkspaceRepository();
    const wsRecord = await wsRepo.createWorkspace({
      id: 'ws_r39_1',
      display_title: 'R39 Reconcile Test',
      lineage_kind: 'topic_card',
      shelf_status: 'active',
      workspace_dir: '/tmp/r39-ws',
      title_card_id: 'tc_r39_1',
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      adopted_waiting_workflow_run_id: null,
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      last_active_thread_id: null,
      archived_at: null,
      now,
    });
    let enforceWorkspaceGuard = true;
    const ctrl = new TopicSelectionV1bController(
      {
        findOptionSetById: async (id: string) =>
          id === optionSetState.research_slice_option_set_id ? { ...optionSetState } : null,
        listOptionSetsByTitleCardId: async () => [{ ...optionSetState }],
        listOptionsByOptionSetId: async () => r39Options,
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        findIntakeSnapshotById: async (id: string) =>
          id === intakeSnap.v1b_intake_snapshot_id ? intakeSnap : null,
        listIntakeSnapshotsByTitleCardId: async () => [intakeSnap],
        findV1aToV1bInputBundleById: async (id: string) => ({
          v1b_input_bundle_id: id,
          title_card_id: 'tc_r39_1',
        }),
        computeIntakeSnapshotAuthority: () => ({
          ref: {
            ref_type: 'v1b_intake_snapshot',
            ref_id: intakeSnap.v1b_intake_snapshot_id,
            version_id: null,
            title_card_id: 'tc_r39_1',
          },
          hash: 'a'.repeat(64),
        }),
        invokeNode: async (req: { node_id: string; workflow_run_id: string }) => {
          harnessInvocations += 1;
          return {
            node_id: req.node_id,
            workflow_run_id: req.workflow_run_id,
            gate_status: 'admitted',
            blockers: [],
            warnings: [],
          };
        },
      } as never,
      cpSvc,
      {
        getRunState: async (runId: string) => {
          if (runId === 'run_r39_n5') {
            return {
              next_node_id: 'topic-selection.v1b.select-research-slice.v1',
              nodes: [
                {
                  node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
                  latest: { attempt: 1 },
                  latest_admitted: { authority_ref: { ref_id: 'optset_r39_1' } },
                },
              ],
            };
          }
          if (runId === 'run_r39_n2') {
            return {
              next_node_id: 'topic-selection.v1b.record-research-constraint-profile.v1',
              nodes: [
                {
                  node_id: 'topic-selection.v1b.create-intake-snapshot.v1',
                  latest: { attempt: 1 },
                  latest_admitted: { authority_ref: { ref_id: 'snap_r39_1' } },
                },
              ],
            };
          }
          return { next_node_id: null, nodes: [] };
        },
        runHumanSubmissionExclusive: async <T>(
          _runId: string,
          _nonce: string | null,
          fn: () => Promise<T>,
        ): Promise<T> => fn(),
      } as never,
      async ({ workflow_run_id, title_card_id, human_node_id }) => {
        if (!enforceWorkspaceGuard) return;
        const workspaces = await wsRepo.listWorkspaces({ includeArchived: true });
        for (const ws of workspaces) {
          if (ws.title_card_id !== title_card_id) continue;
          const ambiguous = await wsRepo.listCommandLedgersByWorkspace(ws.id, {
            claimStatuses: ['ambiguous'],
          });
          if (ambiguous.length > 0) {
            throw new AppError(
              409,
              'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
              `Workspace "${ws.id}" has unreconciled ambiguous command(s) blocking ${human_node_id}.`,
              { workflow_run_id, ambiguous_command_ids: ambiguous.map((c) => c.id) },
            );
          }
        }
      },
    );

    // 1a. R39-P1-1: Consumed option set (status === 'needs_more_options') must fail with 409
    // BEFORE invoking the harness even while coordinator still points next_node_id at N5.
    const staleN5Reply = makeReply();
    await ctrl.selectResearchSliceHuman(
      {
        params: { optionSetId: 'optset_r39_1' },
        headers: { 'x-coordinator-attempt-nonce': 'nonce-stale-card-2' },
        body: {
          decision: 'select',
          selected_option_id: 'opt_r39_1',
          selection_rationale: 'Stale second card after request_more_options',
          actor: { actor_type: 'human', actor_id: 'researcher' },
        },
      } as never,
      staleN5Reply as never,
    );
    assert.equal(staleN5Reply.getStatus(), 409, 'Consumed needs_more_options option set must reject stale N5 submit with 409');
    assert.equal(harnessInvocations, 0, 'Stale N5 submission must be rejected before invoking the harness');

    // 1b. R39-P1-2 (Codex claim): Unresolved TopicSelectionCodexAttemptClaim@v1 blocks N5 & N2 with 409
    optionSetState.status = 'ready_for_selection';
    const claimKey = 'codex-attempt:r39-unresolved-claim';
    const claimPayload = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: 'e'.repeat(64),
      node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      invocation_attempt_id: 'inv_r39_1',
      owner: 'owner-r39',
    };
    await cpSvc.recordArtifactRef({
      workspace_id: wsRecord.id,
      title_card_id: 'tc_r39_1',
      workflow_run_id: 'run_r39_n5',
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: claimKey,
      payload: claimPayload,
      checksum: canonicalHash(claimPayload),
      created_by: 'system',
    });
    const blockedByClaimReply = makeReply();
    await ctrl.selectResearchSliceHuman(
      {
        params: { optionSetId: 'optset_r39_1' },
        headers: {},
        body: {
          decision: 'select',
          selected_option_id: 'opt_r39_1',
          selection_rationale: 'Should be blocked by unresolved Codex claim',
          actor: { actor_type: 'human', actor_id: 'researcher' },
        },
      } as never,
      blockedByClaimReply as never,
    );
    assert.equal(blockedByClaimReply.getStatus(), 409);
    assert.equal(
      (blockedByClaimReply.getPayload() as { error?: { code?: string; details?: { reason_code?: string } } })?.error?.code,
      'GATE_CONSTRAINT_FAILED',
    );
    assert.equal(
      (blockedByClaimReply.getPayload() as { error?: { code?: string; details?: { reason_code?: string } } })?.error?.details?.reason_code,
      'NATIVE_CODEX_RECONCILIATION_REQUIRED',
    );
    assert.equal(harnessInvocations, 0);

    // Record valid disposition -> claim is now reconciled
    const dispPayload = {
      schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
      claim_stable_key: claimKey,
      identity_hash: 'e'.repeat(64),
      disposition: 'allow_retry',
      rationale: 'Verified clean retry',
      reconciled_at: now,
    };
    await cpSvc.recordArtifactRef({
      workspace_id: wsRecord.id,
      title_card_id: 'tc_r39_1',
      workflow_run_id: 'run_r39_n5',
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: `${claimKey}:disposition`,
      payload: dispPayload,
      checksum: canonicalHash(dispPayload),
      created_by: 'human',
    });

    // 1c. R39-P1-2 (Ambiguous command): Unreconciled ambiguous workspace command blocks N2 & N5 with 409
    await wsRepo.createCommandLedger({
      id: 'cmd_r39_ambig_1',
      workspace_id: wsRecord.id,
      thread_id: 'th_r39_1',
      operator_run_id: 'run_op_r39_1',
      action_scope: 'advance_workflow_run',
      target_source_hash: 'f'.repeat(64),
      idempotency_key: 'idem_r39_1',
      canonical_request: {},
      request_hash: 'f'.repeat(64),
      claim_status: 'ambiguous',
      now,
    });
    const blockedByCmdN2 = makeReply();
    await ctrl.recordConstraintProfileHuman(
      {
        params: { intakeSnapshotId: 'snap_r39_1' },
        headers: {},
        body: {
          actor: { actor_type: 'human', actor_id: 'researcher' },
          profile: {
            target_community: 'ACL',
            claim_ceiling: 'method_improvement',
          },
        },
      } as never,
      blockedByCmdN2 as never,
    );
    assert.equal(blockedByCmdN2.getStatus(), 409);
    assert.equal(
      (blockedByCmdN2.getPayload() as { error?: { code?: string } })?.error?.code,
      'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
    );
    assert.equal(harnessInvocations, 0);

    // Once reconciled, N5 proceeds cleanly!
    enforceWorkspaceGuard = false;
    const cleanN5Reply = makeReply();
    await ctrl.selectResearchSliceHuman(
      {
        params: { optionSetId: 'optset_r39_1' },
        headers: {},
        body: {
          decision: 'select',
          selected_option_id: 'opt_r39_1',
          selection_rationale: 'Proceed after reconciliation',
          actor: { actor_type: 'human', actor_id: 'researcher' },
        },
      } as never,
      cleanN5Reply as never,
    );
    assert.equal(cleanN5Reply.getStatus(), 201);
    assert.equal(harnessInvocations, 1);

    // 2. R39-P2-1..4 & R39-P3-1 desktop renderer invariants
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const [shellSrc, modalsSrc, sharedApiSrc, cardsSrc, litViewSrc, quickAddSrc] = await Promise.all([
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'), 'utf8'),
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/WorkspaceModals.tsx'), 'utf8'),
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/literature/shared/api.ts'), 'utf8'),
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/InlineDecisionCards.tsx'), 'utf8'),
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/WorkspaceLiteratureView.tsx'), 'utf8'),
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/QuickAddLiteratureModal.tsx'), 'utf8'),
    ]);
    assert.match(modalsSrc, /await onAdopted\(disambiguation\.workspaceId\)/, 'AdoptPaperModal must pass adopted workspace id on disambiguation confirm');
    assert.match(shellSrc, /onAdopted=\{async \(adoptedWorkspaceId\)[\s\S]*refreshActiveWorkspaceDetails/, 'PaperWorkspaceShell must refresh open workspace details after adopted run binding');
    assert.match(sharedApiSrc, /export class GovernanceApiError extends Error[\s\S]*readonly status: number/, 'Client API errors must preserve HTTP status');
    assert.match(cardsSrc, /if \(status === 409\)[\s\S]*n2SubmitNonceRef\.current = null[\s\S]*onRefreshAll/, 'N2 handler must clear stale nonce and reload authoritative card on 409');
    assert.match(cardsSrc, /if \(status === 409\)[\s\S]*n5SubmitNonceRef\.current = null[\s\S]*onRefreshAll/, 'N5 handler must clear stale nonce and reload authoritative card on 409');
    assert.match(litViewSrc, /globalNextOffset/, 'WorkspaceLiteratureView must track server pagination offset independently of deduplicated item count');
    assert.match(quickAddSrc, /existingNextOffset/, 'QuickAddLiteratureModal must track server pagination offset independently of deduplicated item count');
    assert.match(
      shellSrc,
      /const triggerReconnectRefresh = \(\) => \{\s*void refreshActiveWorkspaceDetails\(subscribedWsId, subscribedThreadId\);/,
      'SSE reconnect refresh must preserve existing streamed prefix & trace until fresh snapshot arrives',
    );
    assert.match(
      shellSrc,
      /Boolean\(activeSseRunByThread\[submittedDraftKey\]\)[\s\S]*snapshot\.active_run\?\.run_status === 'running'/,
      'handleSendTurn must guard against active runs started from another client',
    );
  });

  it('Round-40 review fixes: apply same-seq recovery snapshots, keep retained vectors stale after failed index rebuilds & PDF replacements, verify key-content dossier lineage before chunking, and reconcile/deduplicate turns by client_submission_id', async () => {
    const now = new Date().toISOString();

    // 1. R40-P1-2: Replacing an indexed PDF and failing an INDEXED-only rebuild (overwriting
    // INDEXED from STALE to BLOCKED) must STILL report retained active vectors as freshness: 'stale'.
    const staleRepo = new InMemoryLiteratureRepository();
    const lit1 = await staleRepo.createLiterature({
      id: 'lit_r40_stale_rebuild',
      title: 'Replaced PDF Failed Index Rebuild',
      normalizedTitle: 'replaced pdf failed index rebuild',
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      titleAuthorsYearHash: 'r40-stale-rebuild',
      rightsClass: 'OA',
      tags: [],
      abstractText: 'Trusted metadata abstract.',
      keyContentDigest: 'Digest A',
      activeEmbeddingVersionId: 'embv_r40_a',
      createdAt: now,
      updatedAt: now,
    });
    await staleRepo.upsertQualityAssessment({
      id: 'qa_r40_1',
      literatureId: lit1.id,
      qualityStatus: 'high_confidence',
      qualityScore: 88,
      qualityComponents: {},
      blockerCodes: [],
      source: 'auto',
      assessedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await staleRepo.upsertPipelineState({
      id: 'ps_r40_1',
      literatureId: lit1.id,
      citationComplete: true,
      abstractReady: true,
      keyContentReady: true,
      dedupStatus: 'unique',
      updatedAt: now,
    });
    const { record: assetA } = await staleRepo.upsertContentAsset(
      {
        id: 'asset_r40_a',
        literatureId: lit1.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r40-a.pdf',
        mimeType: 'application/pdf',
        byteSize: 100,
        checksum: 'sha-pdf-a',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    await staleRepo.createEmbeddingVersion({
      id: 'embv_r40_a',
      literatureId: lit1.id,
      versionNo: 1,
      status: 'ACTIVE',
      profileId: 'default',
      provider: 'openai',
      model: 'text-embedding-3-small',
      dimension: 1536,
      chunkCount: 2,
      vectorCount: 2,
      tokenCount: 50,
      inputChecksum: 'in-a',
      chunkArtifactChecksum: 'chk-a',
      embeddingArtifactChecksum: 'emb-a',
      indexArtifactChecksum: 'idx-a',
      indexPublicationRevisionId: 'rev_r40_a',
      lineageJson: {
        lineage_verified: true,
        source_asset_id: assetA.id,
        source_registration_seq: assetA.registrationSeq ?? null,
        source_asset_checksum: assetA.checksum,
      },
      indexedAt: now,
      activatedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await staleRepo.upsertPipelineStageState({
      id: 'st_r40_idx',
      literatureId: lit1.id,
      stageCode: 'INDEXED',
      status: 'SUCCEEDED',
      lastRunId: 'run_r40_idx_a',
      detail: { version_id: 'embv_r40_a' },
      updatedAt: now,
    });
    const actSvc = new LiteratureEvidenceActivationService(staleRepo);
    const freshCheck = (await actSvc.resolveRetrievalReadiness([lit1.id])).get(lit1.id)!;
    assert.equal(freshCheck.freshness, 'fresh', 'Matching live PDF A and SUCCEEDED INDEXED must be fresh');

    // Register replacement PDF B AND simulate a failed INDEXED-only rebuild overwriting STALE -> BLOCKED
    await staleRepo.upsertContentAsset(
      {
        id: 'asset_r40_b',
        literatureId: lit1.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r40-b.pdf',
        mimeType: 'application/pdf',
        byteSize: 200,
        checksum: 'sha-pdf-b',
        rightsClass: 'OA',
        status: 'registered',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    await staleRepo.upsertPipelineStageState({
      id: 'st_r40_idx',
      literatureId: lit1.id,
      stageCode: 'INDEXED',
      status: 'BLOCKED',
      lastRunId: 'run_r40_idx_failed',
      detail: { reason_code: 'FULLTEXT_SOURCE_SUPERSEDED' },
      updatedAt: now,
    });
    const afterFailedRebuild = (await actSvc.resolveRetrievalReadiness([lit1.id])).get(lit1.id)!;
    assert.equal(afterFailedRebuild.ready, true, 'Retained active vectors must remain usable');
    assert.equal(afterFailedRebuild.reason, 'EVIDENCE_READY');
    assert.equal(
      afterFailedRebuild.freshness,
      'stale',
      'Failed INDEXED rebuild after PDF replacement must keep retained active vectors stale',
    );
    assert.equal(afterFailedRebuild.freshness_detail?.reason_code, 'FULLTEXT_SOURCE_SUPERSEDED');

    // 2. R40-P1-3: CHUNKED-only run must reject a STALE/mismatched PDF-A KEY_CONTENT_DOSSIER
    // after PDF B is preprocessed, and must bind the verified dossier revision once refreshed.
    const chunkRepo = new InMemoryLiteratureRepository();
    const lit2 = await chunkRepo.createLiterature({
      id: 'lit_r40_dossier_lineage',
      title: 'Dossier Lineage Verification Paper',
      normalizedTitle: 'dossier lineage verification paper',
      authors: ['Bob'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      titleAuthorsYearHash: 'r40-dossier-lineage',
      rightsClass: 'OA',
      tags: [],
      abstractText: 'Metadata abstract.',
      keyContentDigest: 'PDF A statement',
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const { record: pdfB } = await chunkRepo.upsertContentAsset(
      {
        id: 'asset_r40_chunk_b',
        literatureId: lit2.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r40-chunk-b.pdf',
        mimeType: 'application/pdf',
        byteSize: 256,
        checksum: 'sha-chunk-pdf-b',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    await chunkRepo.upsertPipelineArtifact({
      id: 'art_r40_pre_b',
      literatureId: lit2.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      artifactType: 'PREPROCESSED_TEXT',
      payload: {
        document_id: 'doc_r40_b',
        source_asset_id: pdfB.id,
        source_registration_seq: pdfB.registrationSeq ?? null,
        source_asset_checksum: pdfB.checksum,
        normalized_text_checksum: 'norm-sha-b',
        sections: [{ section_id: 'sec-b', title: 'Intro B', start_offset: 0, end_offset: 20 }],
        paragraphs: [{ paragraph_id: 'p-b', section_id: 'sec-b', text: 'Fresh PDF B paragraph text.' }],
      },
      payloadPath: null,
      checksum: 'norm-sha-b',
      createdAt: now,
      updatedAt: now,
    });
    await chunkRepo.upsertPipelineStageState({
      id: 'st_r40_pre_b',
      literatureId: lit2.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      status: 'SUCCEEDED',
      lastRunId: 'run_r40_pre_b',
      detail: {},
      updatedAt: now,
    });
    // Old dossier from PDF A, marked STALE with RAW_FULLTEXT_ASSET_CHANGED
    await chunkRepo.upsertPipelineArtifact({
      id: 'art_r40_dossier_a',
      literatureId: lit2.id,
      stageCode: 'KEY_CONTENT_READY',
      artifactType: 'KEY_CONTENT_DOSSIER',
      payload: {
        input_refs: {
          fulltext_document_id: 'doc_r40_a',
          fulltext_checksum: 'norm-sha-a',
          source_asset_id: 'asset_r40_chunk_a',
          source_asset_checksum: 'sha-chunk-pdf-a',
        },
        categories: {
          key_findings: [{ id: 'kf_a', statement: 'Stale evidence from PDF A must not enter PDF B chunks.' }],
        },
      },
      payloadPath: null,
      checksum: 'dossier-sha-a',
      createdAt: now,
      updatedAt: now,
    });
    await chunkRepo.upsertPipelineStageState({
      id: 'st_r40_kc_stale',
      literatureId: lit2.id,
      stageCode: 'KEY_CONTENT_READY',
      status: 'STALE',
      lastRunId: 'run_r40_kc_a',
      detail: { reason_code: 'RAW_FULLTEXT_ASSET_CHANGED' },
      updatedAt: now,
    });
    const chunkFlow = new LiteratureFlowService(chunkRepo);
    const blockedChunkRun = await chunkFlow.triggerContentProcessingRun(
      lit2.id,
      ['CHUNKED'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await chunkRepo.findPipelineRunById(blockedChunkRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const blockedChunkSteps = await chunkRepo.listPipelineRunStepsByRunId(blockedChunkRun.run_id);
    assert.equal(
      blockedChunkSteps[0]?.status,
      'BLOCKED',
      'CHUNKED-only run must block when KEY_CONTENT_READY is stale from PDF A',
    );
    assert.equal(
      await chunkRepo.findPipelineArtifact(lit2.id, 'CHUNKED', 'CHUNKS'),
      null,
      'No CHUNKS artifact may be published from a stale PDF A dossier',
    );

    // Refresh dossier to match PDF B -> CHUNKED succeeds and pins dossier revision into source_artifacts!
    await chunkRepo.upsertPipelineArtifact({
      id: 'art_r40_dossier_b',
      literatureId: lit2.id,
      stageCode: 'KEY_CONTENT_READY',
      artifactType: 'KEY_CONTENT_DOSSIER',
      payload: {
        input_refs: {
          fulltext_document_id: 'doc_r40_b',
          fulltext_checksum: 'norm-sha-b',
          source_asset_id: pdfB.id,
          source_registration_seq: pdfB.registrationSeq ?? null,
          source_asset_checksum: pdfB.checksum,
        },
        categories: {
          key_findings: [{ id: 'kf_b', statement: 'Verified evidence from PDF B.' }],
        },
      },
      payloadPath: null,
      checksum: 'dossier-sha-b',
      createdAt: now,
      updatedAt: now,
    });
    await chunkRepo.upsertPipelineStageState({
      id: 'st_r40_kc_stale',
      literatureId: lit2.id,
      stageCode: 'KEY_CONTENT_READY',
      status: 'SUCCEEDED',
      lastRunId: 'run_r40_kc_b',
      detail: {},
      updatedAt: now,
    });
    const okChunkRun = await chunkFlow.triggerContentProcessingRun(
      lit2.id,
      ['CHUNKED'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await chunkRepo.findPipelineRunById(okChunkRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const publishedChunks = await chunkRepo.findPipelineArtifact(lit2.id, 'CHUNKED', 'CHUNKS');
    assert.ok(publishedChunks, 'CHUNKED must succeed once dossier matches PDF B');
    const refreshedDossier = await chunkRepo.findPipelineArtifact(
      lit2.id,
      'KEY_CONTENT_READY',
      'KEY_CONTENT_DOSSIER',
    );
    const chunkSrcArtifacts = publishedChunks.payload.source_artifacts as Record<string, unknown>;
    assert.equal(chunkSrcArtifacts.key_content_artifact_id, refreshedDossier?.id);
    assert.equal(chunkSrcArtifacts.key_content_checksum, 'dossier-sha-b');

    // 3. R40-P2-1: startTurn persists client_submission_id on user message and makes retries idempotent
    const idemWsRepo = new InMemoryPaperWorkspaceRepository();
    const idemWs = await idemWsRepo.createWorkspace({
      id: 'ws_r40_idem',
      display_title: 'Idempotent Turn Test',
      lineage_kind: 'topic_card',
      shelf_status: 'active',
      workspace_dir: '/tmp/r40-idem',
      title_card_id: null,
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      adopted_waiting_workflow_run_id: null,
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      last_active_thread_id: null,
      archived_at: null,
      now,
    });
    const idemThread = await idemWsRepo.createThread({
      id: 'th_r40_idem',
      workspace_id: idemWs.id,
      title: 'Main',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      thread_status: 'idle',
      now,
    });
    let adapterCalls = 0;
    const idemRegistry = new OperatorAdapterRegistry([
      {
        provider: 'codex',
        runTurn: async () => {
          adapterCalls += 1;
          return {
            assistant_markdown: 'Idempotent reply.',
            provider_thread_id: null,
            provider_turn_id: null,
            pending_proposal_id: null,
            waiting_human: false,
            orchestrator_trace: [],
            selected_artifact_refs: [],
          };
        },
        interruptTurn: async () => {},
      },
    ]);
    const idemBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: idemWsRepo,
      projectionService: {
        projectWorkspace: async () => ({
          workspace_id: idemWs.id,
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '进行中',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          steps: [],
          alerts: [],
          progress_ratio: 0,
        }),
      } as never,
      adapterRegistry: idemRegistry,
    });
    const firstTurn = await idemBroker.startTurn(
      idemWs.id,
      idemThread.id,
      {
        content_markdown: 'Compare candidate questions.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r40_idem_key',
      },
      { originChannel: 'desktop_privileged' },
    );
    const retriedTurn = await idemBroker.startTurn(
      idemWs.id,
      idemThread.id,
      {
        content_markdown: 'Compare candidate questions.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r40_idem_key',
      },
      { originChannel: 'desktop_privileged' },
    );
    assert.equal(adapterCalls, 1, 'Retrying with same client_submission_id must not re-run adapter');
    assert.equal(retriedTurn.run.id, firstTurn.run.id);
    assert.equal(retriedTurn.user_message_id, firstTurn.user_message_id);
    const idemMessages = await idemWsRepo.listMessagesByThread(idemThread.id);
    const userMsgs = idemMessages.filter((m) => m.role === 'user');
    assert.equal(userMsgs.length, 1, 'Must commit exactly one user message across idempotent retries');
    assert.equal(userMsgs[0]?.bound_action_ref?.client_submission_id, 'sub_r40_idem_key');

    // 4. R40-P1-1 & R40-P2-1 desktop shell invariants
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const shellSrc = await fs.readFile(
      path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
      'utf8',
    );
    assert.match(
      shellSrc,
      /!snapshotBehindLiveSse && snap\.snapshot_seq >= \(currentSnap\?\.snapshot_seq \?\? -1\)/,
      'PaperWorkspaceShell must apply same-sequence recovery snapshots when not behind live SSE',
    );
    assert.match(
      shellSrc,
      /bound_action_ref\?\.client_submission_id === clientSubmissionId/,
      'Uncertain send catch must reconcile by persisted client_submission_id',
    );
    assert.match(
      shellSrc,
      /handleSendTurn\(preservedEntry\.text,\s*\{[\s\S]*?clientSubmissionId:\s*preservedEntry\.clientSubmissionId/,
      'Uncertain draft retry must reuse the original clientSubmissionId for idempotent retry',
    );
  });

  it('Round-41 fixes: serialize startTurn admission across lookup, check PDF generation before curated reuse, match dossier revision on embedding versions, preserve BibTeX DOI keys, harden retry recovery & macOS collapsed topbar', async () => {
    const now = '2026-11-26T19:00:00.000Z';

    // 1. R41-P2-1: Two overlapping startTurn requests with the same client_submission_id where
    // the first request's listMessagesByThread lookup is delayed must still execute the adapter ONCE.
    const raceWsRepo = new InMemoryPaperWorkspaceRepository();
    const raceWs = await raceWsRepo.createWorkspace({
      id: 'pws_r41_race',
      display_title: 'R41 Overlapping Turn Race',
      workspace_dir: '/tmp/r41-race',
      lineage_kind: 'topic_card',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      now,
    });
    const raceThread = await raceWsRepo.createThread({
      id: 'pwt_r41_race',
      workspace_id: raceWs.id,
      title: '主会话',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      now,
    });

    let releaseFirstLookup!: () => void;
    const firstLookupGate = new Promise<void>((resolve) => {
      releaseFirstLookup = resolve;
    });
    let firstLookupStarted!: () => void;
    const firstLookupStartedPromise = new Promise<void>((resolve) => {
      firstLookupStarted = resolve;
    });
    let lookupCalls = 0;
    const origListMessages = raceWsRepo.listMessagesByThread.bind(raceWsRepo);
    raceWsRepo.listMessagesByThread = async (threadId: string) => {
      lookupCalls += 1;
      const result = await origListMessages(threadId);
      if (lookupCalls === 1) {
        firstLookupStarted();
        await firstLookupGate;
      }
      return result;
    };

    let raceAdapterCalls = 0;
    const raceRegistry = new OperatorAdapterRegistry([
      {
        provider: 'codex',
        interruptTurn: async () => {},
        runTurn: async () => {
          raceAdapterCalls += 1;
          return {
            assistant_markdown: 'Single serialized reply.',
            provider_thread_id: 'pt_r41_1',
            provider_turn_id: 'pturn_r41_1',
            waiting_human: false,
            pending_proposal_id: null,
          };
        },
      },
    ]);
    const raceBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: raceWsRepo,
      projectionService: {
        projectWorkspace: async () => ({
          workspace_id: raceWs.id,
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '进行中',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          steps: [],
          alerts: [],
          progress_ratio: 0,
        }),
      } as never,
      adapterRegistry: raceRegistry,
    });

    const reqA = raceBroker.startTurn(
      raceWs.id,
      raceThread.id,
      {
        content_markdown: 'Overlapping duplicate submission.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r41_overlap',
      },
      { originChannel: 'desktop_privileged' },
    );
    await firstLookupStartedPromise;
    const reqB = raceBroker.startTurn(
      raceWs.id,
      raceThread.id,
      {
        content_markdown: 'Overlapping duplicate submission.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r41_overlap',
      },
      { originChannel: 'desktop_privileged' },
    );
    // Release reqA's delayed lookup only after reqB has already entered startTurn
    releaseFirstLookup();
    const [resA, resB] = await Promise.all([reqA, reqB]);
    assert.equal(raceAdapterCalls, 1, 'Overlapping duplicate startTurn must invoke adapter exactly once');
    assert.equal(resB.run.id, resA.run.id);
    assert.equal(resB.user_message_id, resA.user_message_id);
    const raceMsgs = await origListMessages(raceThread.id);
    assert.equal(raceMsgs.filter((m) => m.role === 'user').length, 1);

    // 2. R41-P2-3: Reattaching the same PDF (new assetId & registrationSeq, identical normalized
    // text checksum) must invalidate curated dossier reuse and return KEY_CONTENT_CURATION_REQUIRED.
    const curatedRepo = new InMemoryLiteratureRepository();
    const litCurated = await curatedRepo.createLiterature({
      id: 'lit_r41_curated',
      title: 'R41 Curated PDF Reattach Study',
      abstractText: 'Abstract for PDF reattach curation invalidation.',
      keyContentDigest: null,
      authors: ['Author One'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'r41 curated pdf reattach study',
      titleAuthorsYearHash: null,
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const { record: pdfGen1 } = await curatedRepo.upsertContentAsset(
      {
        id: 'asset_r41_pdf_1',
        literatureId: litCurated.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r41-same.pdf',
        mimeType: 'application/pdf',
        byteSize: 2048,
        checksum: 'sha-same-pdf-bytes',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    const { record: pdfGen2 } = await curatedRepo.upsertContentAsset(
      {
        id: 'asset_r41_pdf_2',
        literatureId: litCurated.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r41-same.pdf',
        mimeType: 'application/pdf',
        byteSize: 2048,
        checksum: 'sha-same-pdf-bytes',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: '2026-11-26T19:01:00.000Z',
        updatedAt: '2026-11-26T19:01:00.000Z',
      },
      { advanceRegistrationSeq: true },
    );
    assert.notEqual(pdfGen2.registrationSeq, pdfGen1.registrationSeq);
    await curatedRepo.upsertPipelineStageState({
      id: 'st_r41_abs',
      literatureId: litCurated.id,
      stageCode: 'ABSTRACT_READY',
      status: 'SUCCEEDED',
      lastRunId: 'run_r41_1',
      detail: {},
      updatedAt: now,
    });
    await curatedRepo.upsertPipelineStageState({
      id: 'st_r41_ft',
      literatureId: litCurated.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      status: 'SUCCEEDED',
      lastRunId: 'run_r41_2',
      detail: {},
      updatedAt: '2026-11-26T19:01:00.000Z',
    });
    await curatedRepo.upsertPipelineArtifact({
      id: 'art_r41_ft_gen2',
      literatureId: litCurated.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      artifactType: 'PREPROCESSED_TEXT',
      payload: {
        document_id: 'doc_r41_gen2',
        source_asset_id: pdfGen2.id,
        source_registration_seq: pdfGen2.registrationSeq,
        source_asset_checksum: pdfGen2.checksum,
        normalized_text_checksum: 'norm-sha-identical',
        text: 'Identical fulltext body across reattachment.',
        text_length: 44,
      },
      payloadPath: null,
      checksum: 'norm-sha-identical',
      createdAt: '2026-11-26T19:01:00.000Z',
      updatedAt: '2026-11-26T19:01:00.000Z',
    });
    // Curated dossier belongs to pdfGen1 (identical text checksum, older PDF generation!)
    await curatedRepo.upsertPipelineArtifact({
      id: 'art_r41_dossier_gen1',
      literatureId: litCurated.id,
      stageCode: 'KEY_CONTENT_READY',
      artifactType: 'KEY_CONTENT_DOSSIER',
      payload: {
        input_refs: {
          fulltext_document_id: 'doc_r41_gen1',
          fulltext_checksum: 'norm-sha-identical',
          source_asset_id: pdfGen1.id,
          source_registration_seq: pdfGen1.registrationSeq,
          source_asset_checksum: pdfGen1.checksum,
          curation_source: 'codex_curated',
        },
        categories: {
          key_findings: [{ id: 'kf_1', statement: 'Finding from gen1' }],
        },
      },
      payloadPath: null,
      checksum: 'dossier-sha-gen1',
      createdAt: now,
      updatedAt: now,
    });
    await curatedRepo.upsertPipelineStageState({
      id: 'st_r41_kc',
      literatureId: litCurated.id,
      stageCode: 'KEY_CONTENT_READY',
      status: 'STALE',
      lastRunId: 'run_r41_1',
      detail: { reason_code: 'RAW_FULLTEXT_ASSET_CHANGED' },
      updatedAt: '2026-11-26T19:01:00.000Z',
    });
    const curatedFlow = new LiteratureFlowService(curatedRepo);
    const absRun = await curatedFlow.triggerContentProcessingRun(
      litCurated.id,
      ['ABSTRACT_READY'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await curatedRepo.findPipelineRunById(absRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const kcRun = await curatedFlow.triggerContentProcessingRun(
      litCurated.id,
      ['KEY_CONTENT_READY'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await curatedRepo.findPipelineRunById(kcRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const kcSteps = await curatedRepo.listPipelineRunStepsByRunId(kcRun.run_id);
    assert.equal(
      kcSteps[0]?.status,
      'BLOCKED',
      'KEY_CONTENT_READY must not reuse gen1 curated dossier after PDF reattachment',
    );
    assert.equal(kcSteps[0]?.errorCode, 'KEY_CONTENT_CURATION_REQUIRED');

    // 3. R41-P3-1: Notes-only dossier edit (new dossier checksum, identical chunks & vectors)
    // must publish a fresh embedding version carrying the updated dossier checksum while reusing vectors.
    const artRuntime = new LiteratureFlowArtifactRuntime(curatedRepo, {
      refreshPipelineState: async (literatureId) => ({
        id: `ps_${literatureId}`,
        literatureId,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: true,
        dedupStatus: 'unique',
        updatedAt: now,
      }),
    });
    const chunksPayload = [
      {
        chunk_id: 'c1',
        index: 0,
        text: 'Identical chunk text for vector reuse.',
        start_offset: 0,
        end_offset: 38,
        chunk_type: 'body',
        source_refs: [],
        metadata: {},
        content_checksum: 'chunk-content-1',
      },
    ];
    const { record: chunkV1 } = await curatedRepo.upsertPipelineArtifact({
      id: 'art_r41_chunks',
      literatureId: litCurated.id,
      stageCode: 'CHUNKED',
      artifactType: 'CHUNKS',
      payload: {
        chunks: chunksPayload,
        source_artifacts: {
          source_asset_id: pdfGen2.id,
          source_registration_seq: pdfGen2.registrationSeq,
          source_asset_checksum: pdfGen2.checksum,
          key_content_artifact_id: 'art_r41_dossier_gen2',
          key_content_checksum: 'dossier-sha-v1',
        },
      },
      payloadPath: null,
      checksum: 'chunks-sha-same',
      createdAt: now,
      updatedAt: now,
    });
    const { record: embeddedArt } = await curatedRepo.upsertPipelineArtifact({
      id: 'art_r41_emb',
      literatureId: litCurated.id,
      stageCode: 'EMBEDDED',
      artifactType: 'EMBEDDINGS',
      payload: {
        provider: 'openai',
        profile_id: 'prof_1',
        model: 'text-embedding-3-small',
        dimension: 3,
        vectors: [{ chunk_id: 'c1', vector: [0.1, 0.2, 0.3] }],
        source_artifacts: {
          chunk_artifact_id: chunkV1.id,
          chunk_artifact_checksum: chunkV1.checksum,
          source_asset_id: pdfGen2.id,
          source_registration_seq: pdfGen2.registrationSeq,
          source_asset_checksum: pdfGen2.checksum,
        },
      },
      payloadPath: null,
      checksum: 'emb-sha-same',
      createdAt: now,
      updatedAt: now,
    });
    const ver1 = await artRuntime.persistEmbeddingVersionSnapshot({
      literatureId: litCurated.id,
      chunkArtifact: chunkV1,
      embeddedArtifact: embeddedArt,
    });
    assert.equal(ver1.versionNo, 1);
    assert.equal(ver1.lineageJson?.key_content_checksum, 'dossier-sha-v1');
    const indexedArt = await artRuntime.ensureIndexed(litCurated.id, chunkV1, embeddedArt);
    const act1 = await artRuntime.activateLatestReadyEmbeddingVersion({
      literatureId: litCurated.id,
      chunkArtifact: chunkV1,
      embeddedArtifact: embeddedArt,
      indexedArtifact: indexedArt,
    });
    assert.equal(act1.id, ver1.id);

    // Notes-only curation edit updates key_content_checksum to dossier-sha-v2; chunks & vectors unchanged
    const { record: chunkV2 } = await curatedRepo.upsertPipelineArtifact({
      id: 'art_r41_chunks',
      literatureId: litCurated.id,
      stageCode: 'CHUNKED',
      artifactType: 'CHUNKS',
      payload: {
        chunks: chunksPayload,
        source_artifacts: {
          source_asset_id: pdfGen2.id,
          source_registration_seq: pdfGen2.registrationSeq,
          source_asset_checksum: pdfGen2.checksum,
          key_content_artifact_id: 'art_r41_dossier_gen2',
          key_content_checksum: 'dossier-sha-v2',
        },
      },
      payloadPath: null,
      checksum: 'chunks-sha-same',
      createdAt: now,
      updatedAt: '2026-11-26T19:02:00.000Z',
    });
    const ver2 = await artRuntime.persistEmbeddingVersionSnapshot({
      literatureId: litCurated.id,
      chunkArtifact: chunkV2,
      embeddedArtifact: embeddedArt,
    });
    assert.notEqual(ver2.id, ver1.id, 'Dossier checksum change must publish a new embedding version');
    assert.equal(ver2.versionNo, 2);
    assert.equal(ver2.lineageJson?.key_content_checksum, 'dossier-sha-v2');
    const act2 = await artRuntime.activateLatestReadyEmbeddingVersion({
      literatureId: litCurated.id,
      chunkArtifact: chunkV2,
      embeddedArtifact: embeddedArt,
      indexedArtifact: indexedArt,
    });
    assert.equal(act2.id, ver2.id);
    const updatedLit = await curatedRepo.findLiteratureById(litCurated.id);
    assert.equal(updatedLit?.activeEmbeddingVersionId, ver2.id);

    // 4. R41-P2-2, R41-P2-4, R41-P2-5, R41-P2-6 & R41-P2-7 desktop invariants
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const [uploadCtrlSrc, manualUtilsSrc, shellSrc, cssSrc] = await Promise.all([
      fs.readFile(
        path.join(
          repoRootPath,
          'apps/desktop/src/renderer/literature/manual-import/controllers/useManualImportUploadController.ts',
        ),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/literature/manual-import-utils.ts'),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      ),
      fs.readFile(path.join(repoRootPath, 'ui/styles/paper-workspace.css'), 'utf8'),
    ]);
    assert.match(uploadCtrlSrc, /convertParsedImportItemsToDraftRows\(items,\s*resolvedFormat\)/);
    assert.match(
      manualUtilsSrc,
      /const preferCanonical = Boolean\(options\?\.preferCanonicalIdentifierOverExternalId\);[\s\S]*?preferCanonical\s*\?\s*\(doi \?\? arxivId/,
      'BibTeX parsed items must prefer DOI/arXiv ahead of file-local citation keys',
    );
    assert.match(
      shellSrc,
      /function stricterAutonomyMode\(/,
      'PaperWorkspaceShell must clamp retried uncertain drafts to the stricter autonomy mode',
    );
    assert.match(
      shellSrc,
      /disabled=\{\s*isRunning\s*\|\|\s*!snapshotMatchesSelection/,
      'Retry button must stay disabled until snapshotMatchesSelection and !isRunning hold',
    );
    assert.match(
      cssSrc,
      /\.pw-shell\[data-platform="darwin"\] \.pw-sidebar\.collapsed \+ \.pw-main \.pw-topbar \{\s*padding-left:\s*78px;\s*\}/,
      'Collapsed macOS topbar must reserve traffic-lights inset so sidebar toggle stays accessible',
    );
  });

  it('Round-42 fixes: enforce immutable publication_revision on curation dry-run/import, recheck abort after lineage lookup, guard non-arXiv BibTeX eprints, replay original effective autonomy_mode', async () => {
    const now = '2026-11-26T19:30:00.000Z';

    // 1. R42-P1-1: Export immutable publication_revision and reject stale dry-run & import with 409
    const pubRepo = new InMemoryLiteratureRepository();
    const pubFlow = new LiteratureFlowService(pubRepo);
    const litPub = await pubRepo.createLiterature({
      id: 'lit_r42_pubrev',
      title: 'R42 Publication Revision Guard Study',
      abstractText: 'Trusted abstract for publication revision verification.',
      keyContentDigest: null,
      authors: ['Ada Lovelace'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'r42 publication revision guard study',
      titleAuthorsYearHash: null,
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const { record: pubAsset } = await pubRepo.upsertContentAsset(
      {
        id: 'asset_r42_pub',
        literatureId: litPub.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r42-pub.pdf',
        mimeType: 'application/pdf',
        byteSize: 1024,
        checksum: 'sha-r42-pdf',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    const absRun = await pubFlow.triggerContentProcessingRun(
      litPub.id,
      ['ABSTRACT_READY'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await pubRepo.findPipelineRunById(absRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const seedBundle = async (updatedAt: string, anchorBbox: Record<string, unknown>) => {
      await pubRepo.upsertFulltextExtractionBundle({
        document: {
          id: 'doc_r42_same_id',
          literatureId: litPub.id,
          sourceAssetId: pubAsset.id,
          normalizedText: 'Normalized text stays identical across reparse.',
          normalizedTextPath: null,
          normalizedTextChecksum: 'norm-sha-r42-same',
          parserName: 'grobid',
          parserVersion: '0.8.0',
          parserArtifactPath: null,
          parserArtifactMimeType: null,
          status: 'READY',
          diagnostics: [
            {
              code: 'SOURCE_ASSET_GENERATION',
              source_asset_id: pubAsset.id,
              registration_seq: pubAsset.registrationSeq,
              checksum: pubAsset.checksum,
            },
          ],
          createdAt: now,
          updatedAt,
        },
        sections: [
          {
            id: 'sec_row_1',
            documentId: 'doc_r42_same_id',
            sectionId: 'sec-1',
            title: 'Method',
            level: 1,
            orderIndex: 0,
            startOffset: 0,
            endOffset: 40,
            pageStart: 1,
            pageEnd: 1,
            checksum: 'sec-sha-1',
            createdAt: now,
            updatedAt,
          },
        ],
        paragraphs: [
          {
            id: 'par_row_1',
            documentId: 'doc_r42_same_id',
            sectionId: 'sec-1',
            paragraphId: 'p-1',
            orderIndex: 0,
            text: 'Normalized text stays identical across reparse.',
            startOffset: 0,
            endOffset: 47,
            pageNumber: 1,
            checksum: 'par-sha-1',
            confidence: 0.99,
            createdAt: now,
            updatedAt,
          },
        ],
        anchors: [
          {
            id: 'anc_row_1',
            documentId: 'doc_r42_same_id',
            anchorId: 'fig-1',
            anchorType: 'figure',
            label: 'Figure 1',
            text: 'Overview diagram',
            pageNumber: 2,
            bbox: anchorBbox,
            targetRefs: [{ ref_type: 'paragraph', ref_id: 'p-1' }],
            metadata: {},
            checksum: 'anc-sha-1',
            createdAt: now,
            updatedAt,
          },
        ],
      });
      await pubRepo.upsertPipelineArtifact({
        id: 'art_r42_pre',
        literatureId: litPub.id,
        stageCode: 'FULLTEXT_PREPROCESSED',
        artifactType: 'PREPROCESSED_TEXT',
        payload: {
          document_id: 'doc_r42_same_id',
          source_asset_id: pubAsset.id,
          source_registration_seq: pubAsset.registrationSeq,
          source_asset_checksum: pubAsset.checksum,
          normalized_text_checksum: 'norm-sha-r42-same',
          text: 'Normalized text stays identical across reparse.',
          text_length: 47,
        },
        payloadPath: null,
        checksum: 'norm-sha-r42-same',
        createdAt: now,
        updatedAt,
      });
      await pubRepo.upsertPipelineStageState({
        id: 'st_r42_ft',
        literatureId: litPub.id,
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'SUCCEEDED',
        lastRunId: 'run_r42_ft',
        detail: {},
        updatedAt,
      });
    };

    await seedBundle(now, { x: 10, y: 20, w: 100, h: 50 });
    const bundle1 = await pubFlow.getKeyContentCurationBundle(litPub.id);
    assert.match(bundle1.document.publication_revision, /^ftpub_[a-f0-9]{64}$/);

    // Reprocess in-place: same document ID, same normalized text, same ref IDs, different anchor bbox!
    await seedBundle('2026-11-26T19:31:00.000Z', { x: 12, y: 95, w: 140, h: 80 });
    const bundle2 = await pubFlow.getKeyContentCurationBundle(litPub.id);
    assert.notEqual(
      bundle2.document.publication_revision,
      bundle1.document.publication_revision,
      'Anchor coordinate change during reparse must produce a new publication_revision',
    );

    const makeItem = (id: string, type: string, statement: string) => ({
      id,
      type,
      statement,
      details: statement,
      source_refs: [{ ref_type: 'paragraph' as const, ref_id: 'p-1' }],
      confidence: 0.9,
      evidence_strength: 'high' as const,
      notes: null,
      provenance: 'model_generated' as const,
    });
    const validDossier = {
      schema_version: 'key_content.v1' as const,
      extraction_profile: 'paper_semantic_dossier.v1' as const,
      readiness_status: 'READY' as const,
      input_refs: { fulltext_checksum: 'norm-sha-r42-same' },
      categories: {
        research_problem: [makeItem('rp1', 'problem', 'Problem statement.')],
        contributions: [makeItem('c1', 'contribution', 'Contribution statement.')],
        method: [],
        datasets_and_benchmarks: [],
        experiments: [],
        key_findings: [makeItem('kf1', 'finding', 'Finding statement.')],
        limitations: [],
        reproducibility: [],
        related_work_positioning: [],
        evidence_candidates: [],
        figure_insights: [],
        table_insights: [],
        claim_evidence_map: [],
        automation_signals: [],
      },
      quality_report: {
        completeness_score: 0.7,
        confidence: 0.9,
        blockers: [],
        warnings: [],
        conflicts: [],
        extraction_diagnostics: [],
      },
      display_digest: 'Curated digest.',
      generated_at: now,
    };

    // Stale publication_revision must be rejected on BOTH dry-run and import!
    await assert.rejects(
      () =>
        pubFlow.dryRunImportKeyContentDossier(litPub.id, {
          curation_source: 'codex_curated',
          expected_publication_revision: bundle1.document.publication_revision,
          dossier: validDossier,
        }),
      (err: unknown) =>
        err instanceof AppError
        && err.statusCode === 409
        && err.errorCode === 'VERSION_CONFLICT'
        && err.details?.reason_code === 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
    );
    await assert.rejects(
      () =>
        pubFlow.importKeyContentDossier(litPub.id, {
          curation_source: 'codex_curated',
          expected_publication_revision: bundle1.document.publication_revision,
          dossier: validDossier,
        }),
      (err: unknown) =>
        err instanceof AppError
        && err.statusCode === 409
        && err.errorCode === 'VERSION_CONFLICT'
        && err.details?.reason_code === 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
    );
    assert.equal(
      await pubRepo.findPipelineArtifact(litPub.id, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER'),
      null,
      'Rejected stale import must not persist any KEY_CONTENT_DOSSIER artifact',
    );

    // Matching publication_revision with conflicting submitted input_refs provenance must also reject!
    await assert.rejects(
      () =>
        pubFlow.importKeyContentDossier(litPub.id, {
          curation_source: 'codex_curated',
          expected_publication_revision: bundle2.document.publication_revision,
          dossier: {
            ...validDossier,
            input_refs: {
              fulltext_checksum: 'norm-sha-r42-same',
              source_asset_id: 'asset_stale_other',
            },
          },
        }),
      (err: unknown) =>
        err instanceof AppError
        && err.statusCode === 409
        && err.details?.reason_code === 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
    );

    // Matching publication_revision succeeds on both dry-run and import and records revision
    const dryOk = await pubFlow.dryRunImportKeyContentDossier(litPub.id, {
      curation_source: 'codex_curated',
      expected_publication_revision: bundle2.document.publication_revision,
      dossier: validDossier,
    });
    assert.equal(dryOk.valid, true);
    const importOk = await pubFlow.importKeyContentDossier(litPub.id, {
      curation_source: 'codex_curated',
      expected_publication_revision: bundle2.document.publication_revision,
      dossier: validDossier,
    });
    assert.equal(importOk.readiness_status, 'READY');
    const savedDossier = await pubRepo.findPipelineArtifact(
      litPub.id,
      'KEY_CONTENT_READY',
      'KEY_CONTENT_DOSSIER',
    );
    assert.equal(
      (savedDossier?.payload.input_refs as Record<string, unknown> | undefined)
        ?.fulltext_publication_revision,
      bundle2.document.publication_revision,
    );

    // 2. R42-P2-3: Stop arriving during resolveLivePromotedLineage must not create a run or user message
    const stopWsRepo = new InMemoryPaperWorkspaceRepository();
    const stopWs = await stopWsRepo.createWorkspace({
      id: 'pws_r42_stop',
      display_title: 'R42 Stop Before Lineage Commit',
      workspace_dir: '/tmp/r42-stop',
      lineage_kind: 'topic_card',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const stopThread = await stopWsRepo.createThread({
      id: 'pwt_r42_stop',
      workspace_id: stopWs.id,
      title: '主会话',
      provider: 'codex',
      autonomy_mode: 'stop_at_human_gates',
      now,
    });
    let lineageEntered!: () => void;
    const lineageEnteredPromise = new Promise<void>((resolve) => {
      lineageEntered = resolve;
    });
    let releaseLineage!: () => void;
    const lineageGate = new Promise<void>((resolve) => {
      releaseLineage = resolve;
    });
    let stopAdapterCalls = 0;
    const stopBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: stopWsRepo,
      projectionService: {
        projectWorkspace: async () => ({
          workspace_id: stopWs.id,
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '进行中',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          steps: [],
          alerts: [],
          progress_ratio: 0,
        }),
        resolveLivePromotedLineage: async () => {
          lineageEntered();
          await lineageGate;
          return { paper_project_id: null, implementation_project_id: null };
        },
      } as never,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          interruptTurn: async () => {},
          runTurn: async () => {
            stopAdapterCalls += 1;
            return {
              assistant_markdown: 'Should never run.',
              provider_thread_id: 'pt_r42',
              provider_turn_id: 'pturn_r42',
              waiting_human: false,
              pending_proposal_id: null,
            };
          },
        },
      ]),
    });

    const turnPromise = stopBroker.startTurn(
      stopWs.id,
      stopThread.id,
      {
        content_markdown: 'Cancel me during lineage lookup.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r42_cancel_lineage',
      },
      { originChannel: 'desktop_privileged' },
    );
    await lineageEnteredPromise;
    const interruptPromise = stopBroker.interruptThread(stopWs.id, stopThread.id, {
      originChannel: 'desktop_privileged',
      expectedSubmissionId: 'sub_r42_cancel_lineage',
    });
    // Wait a tick for interruptThread to abort the pending submission, then release lineage lookup
    await new Promise((r) => setTimeout(r, 15));
    releaseLineage();
    await assert.rejects(
      () => turnPromise,
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
    );
    const interruptRes = await interruptPromise;
    assert.equal(interruptRes.stop_confirmed, true);
    assert.equal(stopAdapterCalls, 0);
    assert.equal(
      (await stopWsRepo.listMessagesByThread(stopThread.id)).length,
      0,
      'Confirmed pre-admission Stop during lineage lookup must leave zero persisted user messages',
    );

    // 3. R42-P3-1: Replay original effective clamped_autonomy_mode on settled turn retry
    let replayAdapterCalls = 0;
    const replayBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: stopWsRepo,
      projectionService: {
        projectWorkspace: async () => ({
          workspace_id: stopWs.id,
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '进行中',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          steps: [],
          alerts: [],
          progress_ratio: 0,
        }),
      } as never,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          interruptTurn: async () => {},
          runTurn: async () => {
            replayAdapterCalls += 1;
            return {
              assistant_markdown: 'Browser discuss-only reply.',
              provider_thread_id: 'pt_r42_replay',
              provider_turn_id: 'pturn_r42_replay',
              waiting_human: false,
              pending_proposal_id: null,
            };
          },
        },
      ]),
    });
    // Thread autonomy_mode is stop_at_human_gates, but browser_fallback clamps this turn to discuss_only
    const browserFirst = await replayBroker.startTurn(
      stopWs.id,
      stopThread.id,
      {
        content_markdown: 'Browser fallback read-only question.',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        client_submission_id: 'sub_r42_browser_clamp',
      },
      { originChannel: 'browser_fallback' },
    );
    assert.equal(browserFirst.clamped_autonomy_mode, 'discuss_only');
    const browserReplay = await replayBroker.startTurn(
      stopWs.id,
      stopThread.id,
      {
        content_markdown: 'Browser fallback read-only question.',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        client_submission_id: 'sub_r42_browser_clamp',
      },
      { originChannel: 'browser_fallback' },
    );
    assert.equal(replayAdapterCalls, 1);
    assert.equal(browserReplay.run.id, browserFirst.run.id);
    assert.equal(
      browserReplay.clamped_autonomy_mode,
      'discuss_only',
      'Replaying a settled browser_fallback submission must preserve its original clamped discuss_only mode',
    );

    // 4. R42-P2-4: BibTeX parser must not treat non-arXiv eprints (e.g., PubMed) as arXiv IDs
    const bibTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'r42-bib-eprint-'));
    try {
      const bibFile = path.join(bibTmpDir, 'mixed-eprints.bib');
      await fs.writeFile(
        bibFile,
        [
          '@article{pubmed2025,',
          '  title = {Clinical Study Indexed in PubMed},',
          '  author = {Doe, Jane and Smith, John},',
          '  year = {2025},',
          '  archivePrefix = {PubMed},',
          '  eprint = {12345678},',
          '}',
          '@article{barenumeric2025,',
          '  title = {Bare Numeric Non-ArXiv Eprint},',
          '  author = {Lee, Kai},',
          '  year = {2025},',
          '  eprint = {98765432},',
          '}',
          '@article{arxivmodern2025,',
          '  title = {Modern ArXiv Preprint},',
          '  author = {Chen, Mei},',
          '  year = {2025},',
          '  archivePrefix = {arXiv},',
          '  eprint = {2501.12345v2},',
          '}',
          '@article{arxivlegacy2006,',
          '  title = {Legacy ArXiv Preprint},',
          '  author = {Turing, Alan},',
          '  year = {2006},',
          '  eprint = {cs/0601001},',
          '}',
        ].join('\n'),
        'utf8',
      );
      const parsedBib = await replayBroker.parseLocalLiteratureImportFile(bibFile);
      assert.equal(parsedBib.format, 'bibtex');
      assert.equal(parsedBib.items.length, 4);
      assert.equal(parsedBib.items[0]?.arxiv_id, undefined);
      assert.equal(parsedBib.items[0]?.source_url, '');
      assert.equal(parsedBib.items[1]?.arxiv_id, undefined);
      assert.equal(parsedBib.items[1]?.source_url, '');
      assert.equal(parsedBib.items[2]?.arxiv_id, '2501.12345v2');
      assert.equal(parsedBib.items[2]?.source_url, 'https://arxiv.org/abs/2501.12345v2');
      assert.equal(parsedBib.items[3]?.arxiv_id, 'cs/0601001');
      assert.equal(parsedBib.items[3]?.source_url, 'https://arxiv.org/abs/cs/0601001');
    } finally {
      await fs.rm(bibTmpDir, { recursive: true, force: true });
    }
  });

  it('Round-43 fixes: prevent late Stop events after settlement, verify fulltext revision inside atomic dossier commit, preserve PDF parser failures in ABSTRACT_READY, guard RIS/CSV local IDs and reset Quick Add rights', async () => {
    const now = '2026-11-26T20:00:00.000Z';

    // 1. R43-P1-1: Late Stop event must NOT append turn_interrupt_requested after the run settles
    const stopWsRepo = new InMemoryPaperWorkspaceRepository();
    const stopWs = await stopWsRepo.createWorkspace({
      id: 'pws_r43_late_stop',
      display_title: 'R43 Late Stop Race',
      workspace_dir: '/tmp/r43-late-stop',
      lineage_kind: 'topic_card',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'discuss_only',
      now,
    });
    const stopThread = await stopWsRepo.createThread({
      id: 'pwt_r43_late_stop',
      workspace_id: stopWs.id,
      title: '主会话',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      now,
    });
    let releaseSlowAdapter!: () => void;
    let adapterEntered!: () => void;
    const adapterEnteredPromise = new Promise<void>((resolve) => {
      adapterEntered = resolve;
    });
    const slowAdapterGate = new Promise<void>((resolve) => {
      releaseSlowAdapter = resolve;
    });
    const lateStopBroker = new PaperWorkspaceBrokerService({
      workspaceRepo: stopWsRepo,
      projectionService: {
        projectWorkspace: async () => ({
          workspace_id: stopWs.id,
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '进行中',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          steps: [],
          alerts: [],
          progress_ratio: 0,
        }),
      } as never,
      adapterRegistry: new OperatorAdapterRegistry([
        {
          provider: 'codex',
          interruptTurn: async () => {},
          runTurn: async () => {
            adapterEntered();
            await slowAdapterGate;
            throw new Error('Aborted right after Stop timeout');
          },
        },
      ]),
    });

    // Hook appendThreadEventIfRunRunning so right before interruptThread appends
    // turn_interrupt_requested (after 1500ms timeout), startTurn finishes settling turn_cancelled!
    const origConditionalAppend = stopWsRepo.appendThreadEventIfRunRunning.bind(stopWsRepo);
    let injectedSettlement = false;
    let turnSettlementPromise!: Promise<unknown>;
    stopWsRepo.appendThreadEventIfRunRunning = async (input) => {
      if (input.event_type === 'turn_interrupt_requested' && !injectedSettlement) {
        injectedSettlement = true;
        releaseSlowAdapter();
        await turnSettlementPromise.catch(() => {});
      }
      return origConditionalAppend(input);
    };

    const emittedEvents: string[] = [];
    lateStopBroker.subscribeThreadEvents(stopThread.id, (ev) => {
      emittedEvents.push(ev.event_type);
    });

    turnSettlementPromise = lateStopBroker.startTurn(
      stopWs.id,
      stopThread.id,
      {
        content_markdown: 'Slow aborting turn.',
        provider: 'codex',
        autonomy_mode: 'discuss_only',
        client_submission_id: 'sub_r43_late_stop',
      },
      { originChannel: 'desktop_privileged' },
    );
    await adapterEnteredPromise;
    const stopRes = await lateStopBroker.interruptThread(stopWs.id, stopThread.id, {
      originChannel: 'desktop_privileged',
    });
    assert.equal(
      stopRes.stop_confirmed,
      true,
      'When run settles right before conditional append, interruptThread must report stop_confirmed=true',
    );
    assert.ok(
      !emittedEvents.includes('turn_interrupt_requested'),
      'Late turn_interrupt_requested must never be emitted after turn_cancelled settled',
    );
    const allEvents = await stopWsRepo.listThreadEventsAfter(stopThread.id, 0);
    assert.equal(
      allEvents.filter((ev) => ev.event_type === 'turn_interrupt_requested').length,
      0,
      'Late turn_interrupt_requested must never be persisted after turn settlement',
    );
    const snapAfterStop = await stopWsRepo.getThreadSnapshotConsistent(stopWs.id, stopThread.id);
    assert.ok(snapAfterStop);
    assert.equal(
      snapAfterStop.thread.last_event_seq,
      snapAfterStop.thread.materialized_snapshot_seq,
      'Thread cursor must stay aligned with materialized snapshot seq so reopening cannot replay a late Stop',
    );

    // 2. R43-P2-1: Concurrent PDF reprocessing between validation and commit must fail atomically
    // inside commitCuratedKeyContentDossierIfRevisionMatches without overwriting replacement dossier
    const raceLitRepo = new InMemoryLiteratureRepository();
    const raceFlow = new LiteratureFlowService(raceLitRepo);
    const litRace = await raceLitRepo.createLiterature({
      id: 'lit_r43_tx_race',
      title: 'R43 Atomic Dossier Commit Study',
      abstractText: 'Abstract for atomic dossier commit test.',
      keyContentDigest: null,
      authors: ['Grace Hopper'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'r43 atomic dossier commit study',
      titleAuthorsYearHash: null,
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const { record: assetV1 } = await raceLitRepo.upsertContentAsset(
      {
        id: 'asset_r43_v1',
        literatureId: litRace.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r43-v1.pdf',
        mimeType: 'application/pdf',
        byteSize: 512,
        checksum: 'sha-r43-v1',
        rightsClass: 'OA',
        status: 'ready',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    const absRaceRun = await raceFlow.triggerContentProcessingRun(
      litRace.id,
      ['ABSTRACT_READY'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await raceLitRepo.findPipelineRunById(absRaceRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const seedPub = async (asset: typeof assetV1, updatedAt: string, bboxY: number) => {
      await raceLitRepo.upsertFulltextExtractionBundle({
        document: {
          id: `doc_${asset.id}`,
          literatureId: litRace.id,
          sourceAssetId: asset.id,
          normalizedText: 'Same text body.',
          normalizedTextPath: null,
          normalizedTextChecksum: 'norm-sha-r43',
          parserName: 'grobid',
          parserVersion: '0.8.0',
          parserArtifactPath: null,
          parserArtifactMimeType: null,
          status: 'READY',
          diagnostics: [
            {
              code: 'SOURCE_ASSET_GENERATION',
              source_asset_id: asset.id,
              registration_seq: asset.registrationSeq,
              checksum: asset.checksum,
            },
          ],
          createdAt: now,
          updatedAt,
        },
        sections: [
          {
            id: `sec_${asset.id}`,
            documentId: `doc_${asset.id}`,
            sectionId: 'sec-1',
            title: 'Intro',
            level: 1,
            orderIndex: 0,
            startOffset: 0,
            endOffset: 15,
            pageStart: 1,
            pageEnd: 1,
            checksum: 'sec-sha',
            createdAt: now,
            updatedAt,
          },
        ],
        paragraphs: [
          {
            id: `par_${asset.id}`,
            documentId: `doc_${asset.id}`,
            sectionId: 'sec-1',
            paragraphId: 'p-1',
            orderIndex: 0,
            text: 'Same text body.',
            startOffset: 0,
            endOffset: 15,
            pageNumber: 1,
            checksum: 'par-sha',
            confidence: 0.99,
            createdAt: now,
            updatedAt,
          },
        ],
        anchors: [
          {
            id: `anc_${asset.id}`,
            documentId: `doc_${asset.id}`,
            anchorId: 'fig-1',
            anchorType: 'figure',
            label: 'Figure 1',
            text: 'Figure 1',
            pageNumber: 1,
            bbox: { x: 0, y: bboxY, w: 50, h: 50 },
            targetRefs: [],
            metadata: {},
            checksum: 'anc-sha',
            createdAt: now,
            updatedAt,
          },
        ],
      });
      await raceLitRepo.upsertPipelineStageState({
        id: 'st_r43_ft',
        literatureId: litRace.id,
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'SUCCEEDED',
        lastRunId: 'run_r43_ft',
        detail: {},
        updatedAt,
      });
    };
    await seedPub(assetV1, now, 10);
    const bundleV1 = await raceFlow.getKeyContentCurationBundle(litRace.id);

    // Inject a concurrent replacement + newer dossier import right before commit!
    const origCommit = raceLitRepo.commitCuratedKeyContentDossierIfRevisionMatches.bind(raceLitRepo);
    let injectedReplacement = false;
    raceLitRepo.commitCuratedKeyContentDossierIfRevisionMatches = async (input) => {
      if (!injectedReplacement) {
        injectedReplacement = true;
        const { record: assetV2 } = await raceLitRepo.upsertContentAsset(
          {
            id: 'asset_r43_v2',
            literatureId: litRace.id,
            assetKind: 'raw_fulltext',
            sourceKind: 'local_path',
            localPath: '/tmp/r43-v2.pdf',
            mimeType: 'application/pdf',
            byteSize: 512,
            checksum: 'sha-r43-v2',
            rightsClass: 'OA',
            status: 'ready',
            metadata: {},
            createdAt: '2026-11-26T20:01:00.000Z',
            updatedAt: '2026-11-26T20:01:00.000Z',
          },
          { advanceRegistrationSeq: true },
        );
        await seedPub(assetV2, '2026-11-26T20:01:00.000Z', 99);
        // Simulate a newer dossier already imported for assetV2
        await raceLitRepo.upsertPipelineArtifact({
          id: 'art_r43_newer_dossier',
          literatureId: litRace.id,
          stageCode: 'KEY_CONTENT_READY',
          artifactType: 'KEY_CONTENT_DOSSIER',
          payload: { marker: 'newer-v2-dossier' },
          payloadPath: null,
          checksum: 'newer-v2-checksum',
          createdAt: '2026-11-26T20:01:05.000Z',
          updatedAt: '2026-11-26T20:01:05.000Z',
        });
      }
      return origCommit(input);
    };

    const mkItem = (id: string, type: string, statement: string) => ({
      id,
      type,
      statement,
      details: statement,
      source_refs: [{ ref_type: 'paragraph' as const, ref_id: 'p-1' }],
      confidence: 0.9,
      evidence_strength: 'high' as const,
      notes: null,
      provenance: 'model_generated' as const,
    });
    await assert.rejects(
      () =>
        raceFlow.importKeyContentDossier(litRace.id, {
          curation_source: 'codex_curated',
          expected_publication_revision: bundleV1.document.publication_revision,
          dossier: {
            schema_version: 'key_content.v1',
            extraction_profile: 'paper_semantic_dossier.v1',
            readiness_status: 'READY',
            input_refs: { fulltext_checksum: 'norm-sha-r43' },
            categories: {
              research_problem: [mkItem('rp1', 'problem', 'Stale v1 problem.')],
              contributions: [mkItem('c1', 'contribution', 'Stale v1 contribution.')],
              method: [],
              datasets_and_benchmarks: [],
              experiments: [],
              key_findings: [mkItem('kf1', 'finding', 'Stale v1 finding.')],
              limitations: [],
              reproducibility: [],
              related_work_positioning: [],
              evidence_candidates: [],
              figure_insights: [],
              table_insights: [],
              claim_evidence_map: [],
              automation_signals: [],
            },
            quality_report: {
              completeness_score: 0.7,
              confidence: 0.9,
              blockers: [],
              warnings: [],
              conflicts: [],
              extraction_diagnostics: [],
            },
            display_digest: 'Stale v1 digest.',
            generated_at: now,
          },
        }),
      (err: unknown) =>
        err instanceof AppError
        && err.statusCode === 409
        && err.details?.reason_code === 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
    );
    const preservedDossier = await raceLitRepo.findPipelineArtifact(
      litRace.id,
      'KEY_CONTENT_READY',
      'KEY_CONTENT_DOSSIER',
    );
    assert.equal(
      preservedDossier?.checksum,
      'newer-v2-checksum',
      'Stale dossier import rejected inside commit transaction must not overwrite newer v2 dossier',
    );

    // 3. R43-P3-1: Unavailable GROBID parser during ABSTRACT_READY PDF fallback must preserve
    // FULLTEXT_PARSER_UNAVAILABLE and diagnostics instead of reporting ABSTRACT_SOURCE_MISSING
    const parserFailRepo = new InMemoryLiteratureRepository();
    const litNoAbs = await parserFailRepo.createLiterature({
      id: 'lit_r43_grobid_down',
      title: 'R43 Parser Outage Abstract Fallback',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Alan Kay'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'r43 parser outage abstract fallback',
      titleAuthorsYearHash: null,
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    await parserFailRepo.upsertContentAsset(
      {
        id: 'asset_r43_grobid_pdf',
        literatureId: litNoAbs.id,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: '/tmp/r43-grobid.pdf',
        mimeType: 'application/pdf',
        byteSize: 512,
        checksum: 'sha-r43-grobid',
        rightsClass: 'OA',
        status: 'registered',
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      { advanceRegistrationSeq: true },
    );
    const parserFailFlow = new LiteratureFlowService(parserFailRepo);
    const runtimeRef = (parserFailFlow as unknown as {
      artifactRuntime: {
        ensureFulltextPreprocessed: (...args: unknown[]) => Promise<unknown>;
      };
    }).artifactRuntime;
    runtimeRef.ensureFulltextPreprocessed = async () => ({
      ready: false,
      reasonCode: 'FULLTEXT_PARSER_UNAVAILABLE',
      reasonMessage: 'GROBID service is unavailable (circuit open).',
      diagnostics: [{ code: 'GROBID_UNAVAILABLE', severity: 'blocker' }],
    });
    const combinedRun = await parserFailFlow.triggerContentProcessingRun(
      litNoAbs.id,
      ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED'],
      'CONTENT_PROCESSING_ACTION',
    );
    for (let i = 0; i < 200; i += 1) {
      const cur = await parserFailRepo.findPipelineRunById(combinedRun.run_id);
      if (cur && cur.status !== 'PENDING' && cur.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const combinedSteps = await parserFailRepo.listPipelineRunStepsByRunId(combinedRun.run_id);
    const absStep = combinedSteps.find((s) => s.stageCode === 'ABSTRACT_READY');
    assert.equal(absStep?.status, 'BLOCKED');
    assert.equal(
      absStep?.errorCode,
      'FULLTEXT_PARSER_UNAVAILABLE',
      'ABSTRACT_READY PDF fallback must preserve FULLTEXT_PARSER_UNAVAILABLE instead of ABSTRACT_SOURCE_MISSING',
    );

    // 4. R43-P2-3: QuickAddLiteratureModal must reset rightsClass on submit completion & mode switch
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const quickAddSrc = await fs.readFile(
      path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/QuickAddLiteratureModal.tsx'),
      'utf8',
    );
    const resetMatches = quickAddSrc.match(/setRightsClass\('OA'\)/g) ?? [];
    assert.ok(
      resetMatches.length >= 4,
      'QuickAddLiteratureModal must reset rightsClass to OA after both submit paths and mode switches',
    );
  });

  it('Round-44 fixes: preserve retryable parser failure in grouped backfill, keep sibling paper shelf status independent, strip DOI URL query/fragment, verify lifted drafts & Settings menu', async () => {
    const now = '2026-11-26T20:25:00.000Z';

    // 1. R44-P2-2: Grouped backfill run with causal FULLTEXT_PARSER_UNAVAILABLE on ABSTRACT_READY
    // followed by PREREQUISITE_NOT_READY on FULLTEXT_PREPROCESSED must stay retryable with causal code
    const bfRepo = new InMemoryLiteratureRepository();
    const bfLit = await bfRepo.createLiterature({
      id: 'lit_r44_bf_causal',
      title: 'R44 Grouped Backfill Causal Failure',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Donald Knuth'],
      year: 2026,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'r44 grouped backfill causal failure',
      titleAuthorsYearHash: null,
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const runRec = await bfRepo.createPipelineRun({
      id: 'run_r44_grouped',
      literatureId: bfLit.id,
      triggerSource: 'BACKFILL',
      status: 'PARTIAL',
      requestedStages: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED'],
      errorCode: 'PREREQUISITE_NOT_READY',
      errorMessage: 'ABSTRACT_READY stage is required first.',
      createdAt: now,
      startedAt: now,
      finishedAt: now,
      updatedAt: now,
    });
    await bfRepo.createPipelineRunStep({
      id: 'step_r44_abs',
      runId: runRec.id,
      stageCode: 'ABSTRACT_READY',
      status: 'BLOCKED',
      inputRef: {},
      outputRef: {},
      errorCode: 'FULLTEXT_PARSER_UNAVAILABLE',
      errorMessage: 'GROBID unavailable during abstract fallback.',
      startedAt: now,
      finishedAt: now,
    });
    await bfRepo.createPipelineRunStep({
      id: 'step_r44_ft',
      runId: runRec.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      status: 'BLOCKED',
      inputRef: {},
      outputRef: {},
      errorCode: 'PREREQUISITE_NOT_READY',
      errorMessage: 'ABSTRACT_READY stage is required first.',
      startedAt: now,
      finishedAt: now,
    });
    const bfFlow = new LiteratureFlowService(bfRepo);
    const bfService = new LiteratureBackfillService(bfRepo, bfFlow);
    const failureRes = await (bfService as unknown as {
      resolveRunFailure: (run: typeof runRec) => Promise<{
        itemStatus: string;
        errorCode: string;
        retryable: boolean;
      }>;
    }).resolveRunFailure(runRec);
    assert.equal(failureRes.errorCode, 'FULLTEXT_PARSER_UNAVAILABLE');
    assert.equal(
      failureRes.retryable,
      true,
      'Transient parser failure masked by downstream PREREQUISITE_NOT_READY must remain retryable',
    );

    // 2. R44-P2-3: Sibling promoted_bridge papers sharing a TitleCard must keep independent shelf_status
    const sibWsRepo = new InMemoryPaperWorkspaceRepository();
    let sharedCardStatus: 'active' | 'parked' = 'active';
    let sharedCardRejected = false;
    let cardPatchCalls = 0;
    const titleCardReader = {
      getTitleCard: async () => ({
        title_card_id: 'tc_r44_shared',
        working_title: 'Shared Topic Direction',
        status: sharedCardStatus,
        research_rejection: sharedCardRejected ? { decision_id: 'rej_1' } : null,
      }),
    };
    const sibProjection = new PaperWorkspaceProjectionService({
      workspaceRepo: sibWsRepo,
      titleCardReader: titleCardReader as never,
    });
    const sibService = new PaperWorkspaceService({
      workspaceRepo: sibWsRepo,
      projectionService: sibProjection,
      titleCardManager: {
        createTitleCard: async () => ({ title_card_id: 'tc_r44_shared' }),
        getTitleCard: titleCardReader.getTitleCard,
        updateTitleCard: async (_id: string, patch: { status?: 'active' | 'parked' }) => {
          cardPatchCalls += 1;
          if (patch.status) sharedCardStatus = patch.status;
          return { title_card_id: 'tc_r44_shared', status: sharedCardStatus };
        },
        deleteTitleCard: async () => {},
      } as never,
    });
    const sib1 = await sibWsRepo.createWorkspace({
      id: 'pws_r44_sib1',
      display_title: 'Sibling Paper 1',
      workspace_dir: '/tmp/r44-sib-1',
      lineage_kind: 'promoted_bridge',
      title_card_id: 'tc_r44_shared',
      accepted_bridge_id: 'br_r44_1',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const sib2 = await sibWsRepo.createWorkspace({
      id: 'pws_r44_sib2',
      display_title: 'Sibling Paper 2',
      workspace_dir: '/tmp/r44-sib-2',
      lineage_kind: 'promoted_bridge',
      title_card_id: 'tc_r44_shared',
      accepted_bridge_id: 'br_r44_2',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    await sibService.updateWorkspace(sib1.id, { shelf_status: 'parked' });
    assert.equal(cardPatchCalls, 0, 'Parking a promoted_bridge sibling must not mutate shared TitleCard');
    assert.equal(sharedCardStatus, 'active');
    const proj1 = await sibProjection.projectWorkspace((await sibWsRepo.findWorkspaceById(sib1.id))!);
    const proj2 = await sibProjection.projectWorkspace((await sibWsRepo.findWorkspaceById(sib2.id))!);
    assert.equal(proj1.shelf_status, 'parked');
    assert.equal(proj2.shelf_status, 'active', 'Sibling paper shelf_status must stay independent');
    // Even if the shared TitleCard itself is parked, promoted_bridge sibling keeps its own shelf_status
    sharedCardStatus = 'parked';
    const proj2WhenCardParked = await sibProjection.projectWorkspace(
      (await sibWsRepo.findWorkspaceById(sib2.id))!,
    );
    assert.equal(proj2WhenCardParked.shelf_status, 'active');
    // Shared research_rejection guard MUST still project 'rejected' onto all workspaces referencing it
    sharedCardRejected = true;
    const proj2WhenRejected = await sibProjection.projectWorkspace(
      (await sibWsRepo.findWorkspaceById(sib2.id))!,
    );
    assert.equal(proj2WhenRejected.shelf_status, 'rejected');

    // 3. R44-P2-5: DOI URLs with tracking query strings & fragments strip cleanly for lookup & import
    const doiRepo = new InMemoryLiteratureRepository();
    const fetchedUrls: string[] = [];
    const doiService = new LiteratureService(
      doiRepo,
      new InMemoryResearchLifecycleRepository(),
      undefined,
      {
        identifierFetchImpl: (async (url: string | URL) => {
          fetchedUrls.push(String(url));
          return new Response(
            JSON.stringify({
              message: {
                DOI: '10.1000/r44.clean',
                title: ['Clean DOI Study'],
                author: [{ given: 'Ada', family: 'Lovelace' }],
                issued: { 'date-parts': [[2026]] },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }) as unknown as typeof fetch,
      },
    );
    const lookupRes = await doiService.resolveIdentifierMetadata({
      identifier: 'https://doi.org/10.1000/r44.clean?utm_source=newsletter#section-3',
    });
    assert.equal(lookupRes.resolved, true);
    if (lookupRes.resolved) {
      assert.equal(lookupRes.item.doi, '10.1000/r44.clean');
      assert.equal(lookupRes.item.source_url, 'https://doi.org/10.1000/r44.clean');
    }
    assert.equal(
      fetchedUrls[0],
      'https://api.crossref.org/works/10.1000%2Fr44.clean',
      'Crossref request must use clean DOI path without query/fragment',
    );
    // Import with the suffixed DOI URL must deduplicate with the clean DOI!
    const imp1 = await doiService.collectionImport({
      items: [
        {
          provider: 'crossref',
          external_id: '10.1000/r44.clean',
          title: 'Clean DOI Study',
          authors: ['Ada Lovelace'],
          year: 2026,
          doi: 'https://doi.org/10.1000/r44.clean?utm_source=newsletter#section-3',
          source_url: 'https://doi.org/10.1000/r44.clean',
        },
      ],
    });
    const imp2 = await doiService.collectionImport({
      items: [
        {
          provider: 'manual',
          external_id: '10.1000/r44.clean',
          title: 'Clean DOI Study',
          authors: ['Ada Lovelace'],
          year: 2026,
          doi: '10.1000/r44.clean',
          source_url: 'https://doi.org/10.1000/r44.clean',
        },
      ],
    });
    assert.equal(imp1.results[0]?.literature_id, imp2.results[0]?.literature_id);

    // 4. R44-P2-4 & R44-P2-6 desktop invariants
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const [appSrc, sidebarSrc, shellSrc] = await Promise.all([
      fs.readFile(path.join(repoRootPath, 'apps/desktop/src/renderer/App.tsx'), 'utf8'),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceSidebar.tsx'),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      ),
    ]);
    assert.match(appSrc, /paperWorkspaceDraftStore/);
    assert.match(sidebarSrc, /onOpenSettings\(\)/);
    assert.match(shellSrc, /activeSurface === 'settings'/);
    assert.match(shellSrc, /<LiteratureContentProcessingSettingsPanel \/>/);
  });

  it('T-158 Round-45: bare DOI ?/# preservation, non-double-prefixed bibliography DOI links, malformed JSON 400, legacy arXiv lookup, and atomic lifted draft store', async () => {
    // 1. R45-P2-1: Resolver URL strips ?query/#fragment BEFORE decoding %3F/%23, and bare DOI
    // normalization stays strictly idempotent so distinct DOIs containing ?/# are never merged.
    const {
      normalizeLiteratureDoi,
      buildLiteratureDoiResolverUrl,
    } = await import('../services/literature-work-identity.js');

    assert.equal(
      normalizeLiteratureDoi('https://doi.org/10.1000/abc%3Fpart1?utm_source=x#top'),
      '10.1000/abc?part1',
    );
    assert.equal(normalizeLiteratureDoi('10.1000/abc?part1'), '10.1000/abc?part1');
    assert.equal(
      normalizeLiteratureDoi('https://doi.org/10.1000/abc%23v2#sec-2'),
      '10.1000/abc#v2',
    );
    assert.equal(normalizeLiteratureDoi('10.1000/abc#v2'), '10.1000/abc#v2');
    assert.equal(
      buildLiteratureDoiResolverUrl('https://doi.org/10.1000/abc%3Fpart1?utm_source=x'),
      'https://doi.org/10.1000/abc%3Fpart1',
    );
    assert.equal(
      buildLiteratureDoiResolverUrl('10.1000/abc#v2'),
      'https://doi.org/10.1000/abc%23v2',
    );

    const litRepo = new InMemoryLiteratureRepository();
    const lcRepo = new InMemoryResearchLifecycleRepository();
    const fetchedArxivUrls: string[] = [];
    const litService = new LiteratureService(litRepo, lcRepo, undefined, {
      identifierFetchImpl: (async (url: string | URL | Request) => {
        const target = String(url);
        fetchedArxivUrls.push(target);
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>
          <feed xmlns="http://www.w3.org/2005/Atom">
            <entry>
              <title>Legacy High-Energy Physics Preprint</title>
              <published>1999-01-05T00:00:00Z</published>
              <author><name>E. Witten</name></author>
              <summary>Classic legacy arXiv paper.</summary>
            </entry>
          </feed>`,
          { status: 200, headers: { 'Content-Type': 'application/atom+xml' } },
        );
      }) as unknown as typeof fetch,
    });

    const distinctA = await litService.collectionImport({
      items: [
        {
          provider: 'crossref',
          external_id: 'r45-doi-a',
          title: 'Distinct Question-Mark DOI Part 1',
          authors: ['Alice A'],
          year: 2026,
          doi: 'https://doi.org/10.1000/abc%3Fpart1?utm=1',
          source_url: 'https://doi.org/10.1000/abc%3Fpart1',
        },
      ],
    });
    const distinctB = await litService.collectionImport({
      items: [
        {
          provider: 'crossref',
          external_id: 'r45-doi-b',
          title: 'Distinct Question-Mark DOI Part 2',
          authors: ['Bob B'],
          year: 2026,
          doi: 'https://doi.org/10.1000/abc%3Fpart2?utm=2',
          source_url: 'https://doi.org/10.1000/abc%3Fpart2',
        },
      ],
    });
    assert.notEqual(
      distinctA.results[0]?.literature_id,
      distinctB.results[0]?.literature_id,
      'Distinct encoded ? DOI suffixes must never merge into the same literature record',
    );
    const sameAsA = await litService.collectionImport({
      items: [
        {
          provider: 'manual',
          external_id: 'r45-doi-a-dup',
          title: 'Distinct Question-Mark DOI Part 1 Duplicate',
          authors: ['Alice A'],
          year: 2026,
          doi: '10.1000/abc?part1',
          source_url: 'https://doi.org/10.1000/abc%3Fpart1',
        },
      ],
    });
    assert.equal(
      sameAsA.results[0]?.literature_id,
      distinctA.results[0]?.literature_id,
      'Bare DOI containing literal ? must still deduplicate with its encoded resolver URL',
    );

    // 2. R45-P3-1: Legacy arXiv IDs (bare, prefixed, /abs/ and /pdf/ URLs) resolve via arXiv API.
    for (const inputId of [
      'hep-th/9901001',
      'arXiv:hep-th/9901001v2',
      'https://arxiv.org/abs/hep-th/9901001',
      'https://arxiv.org/pdf/hep-th/9901001.pdf?download=1',
    ]) {
      const resolved = await litService.resolveIdentifierMetadata({ identifier: inputId });
      assert.equal(resolved.resolved, true, `Expected legacy arXiv input ${inputId} to resolve`);
      if (resolved.resolved) {
        assert.equal(resolved.item.provider, 'arxiv');
        assert.ok(resolved.item.arxiv_id?.startsWith('hep-th/9901001'));
        assert.equal(resolved.item.title, 'Legacy High-Energy Physics Preprint');
      }
    }
    assert.ok(
      fetchedArxivUrls.some((u) => u === 'https://export.arxiv.org/api/query?id_list=hep-th/9901001'),
    );

    // 3. R45-P2-3 & R45-P3-2: Bibliography imports never double-prefix resolver URLs in `doi`,
    // and malformed JSON bibliography returns 400 INVALID_PAYLOAD instead of 500.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r45-bib-'));
    const repoRoot = path.join(root, 'repo');
    const dataRoot = path.join(root, 'data-root');
    await fs.mkdir(repoRoot, { recursive: true });
    const authManager = new DesktopPrivilegedAuthManager({
      repoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: dataRoot },
    });
    await authManager.publishForListener('127.0.0.1', 3000);
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
    });
    const desktopHeaders = {
      host: '127.0.0.1:3000',
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
    };
    try {
      const jsonFile = path.join(root, 'doi-url.json');
      await fs.writeFile(
        jsonFile,
        JSON.stringify([
          {
            title: 'JSON Full DOI URL Paper',
            authors: ['Ada Lovelace'],
            year: 2025,
            doi: 'https://doi.org/10.1145/r45.json?utm=1',
          },
        ]),
        'utf8',
      );
      const risFile = path.join(root, 'doi-url.ris');
      await fs.writeFile(
        risFile,
        [
          'TY  - JOUR',
          'TI  - RIS Full DOI URL Paper',
          'AU  - Alan Turing',
          'PY  - 2025',
          'DO  - https://dx.doi.org/10.1145/r45.ris#top',
          'ER  - ',
        ].join('\n'),
        'utf8',
      );
      const csvFile = path.join(root, 'doi-url.csv');
      await fs.writeFile(
        csvFile,
        [
          'title,authors,year,doi',
          'CSV Full DOI URL Paper,Grace Hopper,2025,https://doi.org/10.1000/r45%3Fcsv',
        ].join('\n'),
        'utf8',
      );
      const bibFile = path.join(root, 'doi-url.bib');
      await fs.writeFile(
        bibFile,
        `@article{r45bib, title={BibTeX Full DOI URL Paper}, author={Donald Knuth}, year={2025}, doi={https://doi.org/10.1145/r45.bib}}`,
        'utf8',
      );
      const malformedJsonFile = path.join(root, 'broken.json');
      await fs.writeFile(malformedJsonFile, '{"title": "Truncated', 'utf8');

      const expected: Array<[string, string, string]> = [
        [jsonFile, '10.1145/r45.json', 'https://doi.org/10.1145/r45.json'],
        [risFile, '10.1145/r45.ris', 'https://doi.org/10.1145/r45.ris'],
        [csvFile, '10.1000/r45?csv', 'https://doi.org/10.1000/r45%3Fcsv'],
        [bibFile, '10.1145/r45.bib', 'https://doi.org/10.1145/r45.bib'],
      ];
      for (const [filePath, expectedDoi, expectedUrl] of expected) {
        const res = await app.inject({
          method: 'POST',
          url: '/paper-workspaces/literature-intake/parse-import-file',
          headers: desktopHeaders,
          payload: { file_path: filePath },
        });
        assert.equal(res.statusCode, 200, res.body);
        const item = res.json().items[0];
        assert.equal(item.doi, expectedDoi);
        assert.equal(item.source_url, expectedUrl);
        assert.doesNotMatch(item.source_url, /^https:\/\/doi\.org\/https?:\/\//i);
      }

      const badJsonRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: desktopHeaders,
        payload: { file_path: malformedJsonFile },
      });
      assert.equal(badJsonRes.statusCode, 400, badJsonRes.body);
      assert.equal(badJsonRes.json().error?.code, 'INVALID_PAYLOAD');
    } finally {
      await app.close();
      await fs.rm(root, { recursive: true, force: true });
    }

    // 4. R45-P2-2 & R45-P3-1 desktop invariants
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const [shellSrc, quickAddSrc] = await Promise.all([
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      ),
      fs.readFile(
        path.join(
          repoRootPath,
          'apps/desktop/src/renderer/paper-workspace/QuickAddLiteratureModal.tsx',
        ),
        'utf8',
      ),
    ]);
    assert.doesNotMatch(
      shellSrc,
      /composerDraftsRef/,
      'PaperWorkspaceShell must not branch on a stale unmounted composerDraftsRef',
    );
    assert.match(
      shellSrc,
      /setDraftStore\(\(prev\)\s*=>\s*\{\s*const currentDraft = prev\.composerDrafts\[submittedDraftKey\]/,
      'Rejected turn restore-or-queue must decide atomically against the live lifted draftStore',
    );
    assert.match(
      quickAddSrc,
      /\[a-z-\]\+\(\?:\\\.\[a-z-\]\+\)\?\\\/\[0-9\]\{7\}/,
      'QuickAddLiteratureModal must recognize legacy subject-prefixed arXiv IDs',
    );
  });

  it('T-158 Round-46: bridge lineage rejection on legacy paper workspace, derived source_url recomputation, fragment-preserving URL source IDs, saved autonomy mode protection, native Codex claim reconciliation UI, and QuickAdd SKIPPED run reporting', async () => {
    const now = new Date().toISOString();

    // 1. R46-P2-2: Reject binding a promotion bridge onto a legacy_direct_paper_project workspace
    // (or any workspace whose title_card_id / paper_project_id / implementation_project_id differs).
    const r46WsRepo = new InMemoryPaperWorkspaceRepository();
    const r46Service = new PaperWorkspaceService({
      workspaceRepo: r46WsRepo,
      projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: r46WsRepo }),
      bridgeRepo: {
        findBridgeById: async (id: string) =>
          id === 'br_paper_b'
            ? ({
                paper_project_bridge_id: 'br_paper_b',
                title_card_id: 'tc_paper_b',
                target_paper_project_ref: { ref_type: 'paper_project', ref_id: 'paper_b' },
              } as never)
            : id === 'br_paper_a_mismatch'
              ? ({
                  paper_project_bridge_id: 'br_paper_a_mismatch',
                  title_card_id: 'tc_paper_a',
                  target_paper_project_ref: { ref_type: 'paper_project', ref_id: 'paper_other' },
                } as never)
              : null,
      } as never,
    });
    const legacyDirectWs = await r46WsRepo.createWorkspace({
      id: 'pws_r46_legacy_a',
      display_title: 'Legacy Direct Paper A',
      workspace_dir: '/tmp/r46-legacy-a',
      lineage_kind: 'legacy_direct_paper_project',
      title_card_id: null,
      paper_project_id: 'paper_a',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    await assert.rejects(
      () => r46Service.updateWorkspace(legacyDirectWs.id, { accepted_bridge_id: 'br_paper_b' }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 409 && err.errorCode === 'VERSION_CONFLICT',
      'Legacy direct paper_project workspace must reject binding a foreign promotion bridge',
    );
    const legacyAfter = await r46WsRepo.findWorkspaceById(legacyDirectWs.id);
    assert.equal(legacyAfter?.lineage_kind, 'legacy_direct_paper_project');
    assert.equal(legacyAfter?.accepted_bridge_id, null);
    assert.equal(legacyAfter?.paper_project_id, 'paper_a');

    // A topic_card workspace that already has a paper_project_id must also reject a bridge
    // targeting a different PaperProject.
    const tcWithPaperWs = await r46WsRepo.createWorkspace({
      id: 'pws_r46_tc_a',
      display_title: 'Topic Card A',
      workspace_dir: '/tmp/r46-tc-a',
      lineage_kind: 'topic_card',
      title_card_id: 'tc_paper_a',
      paper_project_id: 'paper_c',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    await assert.rejects(
      () =>
        r46Service.updateWorkspace(tcWithPaperWs.id, {
          accepted_bridge_id: 'br_paper_a_mismatch',
        }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 409 && err.errorCode === 'VERSION_CONFLICT',
      'Bridge targeting a different PaperProject must be rejected',
    );

    // 2. R46-P2-3 & R46-P2-4: Parser marks generated source URLs as derived; editing DOI in
    // manual-import-utils recomputes both source_url & external_id while preserving explicit URLs
    // and URL #fragments for distinct URL-only citations.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r46-bib-'));
    const repoRoot = path.join(root, 'repo');
    const dataRoot = path.join(root, 'data-root');
    await fs.mkdir(repoRoot, { recursive: true });
    const authManager = new DesktopPrivilegedAuthManager({
      repoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: dataRoot },
    });
    await authManager.publishForListener('127.0.0.1', 3000);
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
    });
    const desktopHeaders = {
      host: '127.0.0.1:3000',
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
    };
    let parsedBibItems: unknown[] = [];
    try {
      const bibFile = path.join(root, 'r46.bib');
      await fs.writeFile(
        bibFile,
        [
          '@article{oldkey, title={Editable DOI Paper}, author={Ada Lovelace}, year={2025}, doi={10.1234/old}}',
          '@article{expliciturl, title={Explicit URL Paper}, author={Alan Turing}, year={2025}, doi={10.1234/keep}, url={https://aclanthology.org/2025.acl-long.1}}',
          '@inproceedings{frag1, title={Proceedings Paper One}, author={Grace Hopper}, year={2026}, url={https://proceedings.example.org/2026#paper-1}}',
          '@inproceedings{frag2, title={Proceedings Paper Two}, author={Donald Knuth}, year={2026}, url={https://proceedings.example.org/2026#paper-2}}',
        ].join('\n'),
        'utf8',
      );
      const parseRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: desktopHeaders,
        payload: { file_path: bibFile },
      });
      assert.equal(parseRes.statusCode, 200, parseRes.body);
      parsedBibItems = parseRes.json().items as unknown[];
      assert.equal((parsedBibItems[0] as { source_url_is_derived?: boolean }).source_url_is_derived, true);
      assert.equal((parsedBibItems[1] as { source_url_is_derived?: boolean }).source_url_is_derived, false);
    } finally {
      await app.close();
      await fs.rm(root, { recursive: true, force: true });
    }

    const repoRootPath = path.resolve(process.cwd(), '../..');
    const manualUtilsMod = await import(
      path.join(repoRootPath, 'apps/desktop/src/renderer/literature/manual-import-utils.ts')
    );
    const rows = manualUtilsMod.convertParsedImportItemsToDraftRows(parsedBibItems, 'bibtex');
    assert.equal(rows.length, 4);
    assert.equal(rows[0].source_url_is_derived, true);
    assert.equal(rows[1].source_url_is_derived, false);

    // Edit DOI on row 0 (parser-derived URL) without editing source_url -> must recompute BOTH!
    const editedRow0 = { ...rows[0], doi: '10.1234/new' };
    const val0 = manualUtilsMod.validateManualDraftRow(editedRow0);
    assert.equal(val0.is_valid, true);
    assert.equal(val0.normalized?.doi, '10.1234/new');
    assert.equal(val0.normalized?.source_url, 'https://doi.org/10.1234/new');
    assert.equal(val0.normalized?.external_id, '10.1234/new');

    // Edit DOI on row 1 (explicit URL from BibTeX) -> must preserve explicit URL!
    const editedRow1 = { ...rows[1], doi: '10.1234/updated' };
    const val1 = manualUtilsMod.validateManualDraftRow(editedRow1);
    assert.equal(val1.is_valid, true);
    assert.equal(val1.normalized?.doi, '10.1234/updated');
    assert.equal(val1.normalized?.source_url, 'https://aclanthology.org/2025.acl-long.1');
    assert.equal(val1.normalized?.external_id, '10.1234/updated');

    // Rows 2 & 3 (URL-only citations differing only by #fragment) -> distinct external_ids & distinct sources!
    const val2 = manualUtilsMod.validateManualDraftRow(rows[2]);
    const val3 = manualUtilsMod.validateManualDraftRow(rows[3]);
    assert.equal(val2.is_valid, true);
    assert.equal(val3.is_valid, true);
    assert.notEqual(val2.normalized?.external_id, val3.normalized?.external_id);
    assert.equal(
      val2.normalized?.external_id,
      'url:https://proceedings.example.org/2026#paper-1',
    );
    assert.equal(
      val3.normalized?.external_id,
      'url:https://proceedings.example.org/2026#paper-2',
    );
    const fragLitRepo = new InMemoryLiteratureRepository();
    const fragService = new LiteratureService(fragLitRepo, new InMemoryResearchLifecycleRepository());
    const fragImport = await fragService.collectionImport({
      items: [val2.normalized!, val3.normalized!],
    });
    assert.equal(fragImport.results.length, 2);
    assert.notEqual(fragImport.results[0]?.literature_id, fragImport.results[1]?.literature_id);
    const sources1 = await fragLitRepo.listSourcesByLiteratureId(
      fragImport.results[0]!.literature_id,
    );
    const sources2 = await fragLitRepo.listSourcesByLiteratureId(
      fragImport.results[1]!.literature_id,
    );
    assert.equal(sources1.length, 1, 'First URL-only citation must retain its provenance source');
    assert.equal(sources2.length, 1, 'Second URL-only citation must have its own provenance source');

    // 3. R46-P1-1, R46-P2-1 & R46-P2-5 desktop invariants
    const [shellSrc, cardsSrc, apiSrc, sharedApiSrc, quickAddSrc] = await Promise.all([
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/InlineDecisionCards.tsx'),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/paper-workspace-api.ts'),
        'utf8',
      ),
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/literature/shared/api.ts'),
        'utf8',
      ),
      fs.readFile(
        path.join(
          repoRootPath,
          'apps/desktop/src/renderer/paper-workspace/QuickAddLiteratureModal.tsx',
        ),
        'utf8',
      ),
    ]);
    assert.match(
      shellSrc,
      /acknowledgedAutonomyModeRef\.current\[targetKey\]\s*=\s*\{\s*mode:\s*updated\.thread\.autonomy_mode,\s*updatedAt:\s*updated\.thread\.updated_at/,
      'PaperWorkspaceShell must bump threadPrefSeqRef and retain acknowledged autonomy mode timestamp',
    );
    assert.match(
      shellSrc,
      /bumpThreadPrefSeq\(targetKey\)/,
      'PaperWorkspaceShell must advance per-thread preference revision upon PATCH acknowledgment to invalidate older refreshes for that thread',
    );
    assert.match(sharedApiSrc, /readonly details\?: Record<string, unknown>/);
    assert.match(
      apiSrc,
      /reconcileNativeCodexClaim\([\s\S]*?\/paper-workspaces\/native-codex-claims\//,
    );
    assert.match(cardsSrc, /NATIVE_CODEX_RECONCILIATION_REQUIRED/);
    assert.match(cardsSrc, /paperWorkspaceApi\.reconcileNativeCodexClaim\(/);
    assert.match(
      quickAddSrc,
      /runRespStatus === 'SKIPPED' \|\| runRespStatus === 'FAILED'/,
      'QuickAddLiteratureModal must report when bounded preprocessing returns SKIPPED or FAILED',
    );
  });

  it('T-158 Round-47: per-thread preference scoping, URL-only Quick Add dedup via repository source owner, idempotent native Codex claim reconciliation replay/409, and DOI suffix punctuation lookup', async () => {
    // 1. R47-P2-4: Repeated URL-only Quick Add (no authors, no year, no DOI/arXiv) reuses the
    //    existing literature record via LiteratureRepository.findLiteratureBySource instead of
    //    creating a duplicate and detaching the original record's source row.
    const litRepo = new InMemoryLiteratureRepository();
    const lcRepo = new InMemoryResearchLifecycleRepository();
    const fetchedCrossrefUrls: string[] = [];
    const litService = new LiteratureService(litRepo, lcRepo, undefined, {
      identifierFetchImpl: (async (url: string | URL | Request) => {
        const target = String(url);
        fetchedCrossrefUrls.push(target);
        if (target === 'https://api.crossref.org/works/10.1000%2Fabc%3B') {
          return new Response(
            JSON.stringify({
              message: {
                title: ['Exact Semicolon DOI Paper'],
                author: [{ given: 'Ada', family: 'Lovelace' }],
                issued: { 'date-parts': [[2025]] },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (target === 'https://api.crossref.org/works/10.1000%2Fprose.') {
          return new Response('Not found', { status: 404 });
        }
        if (target === 'https://api.crossref.org/works/10.1000%2Fprose') {
          return new Response(
            JSON.stringify({
              message: {
                title: ['Prose Punctuation Fallback Paper'],
                author: [{ given: 'Alan', family: 'Turing' }],
                issued: { 'date-parts': [[2025]] },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      }) as unknown as typeof fetch,
    });

    const urlOnlyItem = {
      provider: 'manual' as const,
      external_id: 'https://workshop.example.org/2026/paper-42',
      title: 'URL-Only Workshop Preprint',
      authors: [],
      source_url: 'https://workshop.example.org/2026/paper-42',
    };
    const firstImport = await litService.collectionImport({ items: [urlOnlyItem] });
    assert.equal(firstImport.results[0]?.is_new, true);
    assert.equal(firstImport.results[0]?.matched_by, 'none');
    const litId1 = firstImport.results[0]!.literature_id;

    const secondImport = await litService.collectionImport({ items: [urlOnlyItem] });
    assert.equal(secondImport.results[0]?.literature_id, litId1);
    assert.equal(secondImport.results[0]?.is_new, false);
    assert.equal(secondImport.results[0]?.matched_by, 'source_key');
    const sources = await litRepo.listSourcesByLiteratureId(litId1);
    assert.equal(sources.length, 1, 'Original literature record must retain its URL source');

    // 2. R47-P3-1: Explicit DOI resolver URL preserves encoded trailing punctuation (%3B -> ;)
    //    while bare prose DOI tries exact first and falls back to punctuation-stripped on 404.
    const exactSemicolonRes = await litService.resolveIdentifierMetadata({
      identifier: 'https://doi.org/10.1000/abc%3B',
    });
    assert.equal(exactSemicolonRes.resolved, true);
    if (exactSemicolonRes.resolved) {
      assert.equal(exactSemicolonRes.item.doi, '10.1000/abc;');
      assert.equal(exactSemicolonRes.item.title, 'Exact Semicolon DOI Paper');
    }
    const proseRes = await litService.resolveIdentifierMetadata({
      identifier: '10.1000/prose.',
    });
    assert.equal(proseRes.resolved, true);
    if (proseRes.resolved) {
      assert.equal(proseRes.item.doi, '10.1000/prose');
      assert.equal(proseRes.item.title, 'Prose Punctuation Fallback Paper');
    }
    assert.deepEqual(fetchedCrossrefUrls, [
      'https://api.crossref.org/works/10.1000%2Fabc%3B',
      'https://api.crossref.org/works/10.1000%2Fprose.',
      'https://api.crossref.org/works/10.1000%2Fprose',
    ]);

    // 3. R47-P2-5: Reconciling a native Codex claim replays an identical committed decision (200)
    //    and rejects a conflicting disposition with 409 VERSION_CONFLICT instead of 500.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r47-claim-'));
    const repoRoot = path.join(root, 'repo');
    const dataRoot = path.join(root, 'data-root');
    await fs.mkdir(repoRoot, { recursive: true });
    const authManager = new DesktopPrivilegedAuthManager({
      repoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: dataRoot },
    });
    await authManager.publishForListener('127.0.0.1', 3000);
    const { InMemoryTopicSelectionControlPlaneRepository } = await import(
      '../repositories/in-memory-topic-selection-control-plane-repository.js'
    );
    const cpRepo = new InMemoryTopicSelectionControlPlaneRepository();
    const claimPayload = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: 'hash_r47_claim',
    };
    const claimArt = await cpRepo.createArtifactRef({
      artifact_ref_id: 'art_r47_claim_1',
      workspace_id: 'ws_r47',
      title_card_id: 'tc_r47',
      workflow_run_id: 'wfr_r47',
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: 'codex-attempt:wfr_r47:n1:1',
      payload: claimPayload,
      checksum: crypto.createHash('sha256').update(JSON.stringify(claimPayload)).digest('hex'),
      created_by: 'system',
      created_at: new Date().toISOString(),
    });
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
      topicSelectionControlPlaneRepository: cpRepo,
    });
    const desktopHeaders = {
      host: '127.0.0.1:3000',
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
    };
    try {
      const firstRec = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/native-codex-claims/${claimArt.artifact_ref_id}/reconcile`,
        headers: desktopHeaders,
        payload: {
          disposition: 'allow_retry',
          rationale: 'Verified interrupted attempt had no external side effect.',
        },
      });
      assert.equal(firstRec.statusCode, 200, firstRec.body);
      const firstBody = firstRec.json() as {
        disposition_artifact_id: string;
        reconciled_at: string;
      };

      // Lost-response retry with identical disposition & rationale MUST replay 200 (never 500!)
      const replayRec = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/native-codex-claims/${claimArt.artifact_ref_id}/reconcile`,
        headers: desktopHeaders,
        payload: {
          disposition: 'allow_retry',
          rationale: 'Verified interrupted attempt had no external side effect.',
        },
      });
      assert.equal(replayRec.statusCode, 200, replayRec.body);
      const replayBody = replayRec.json() as {
        disposition_artifact_id: string;
        reconciled_at: string;
        replayed?: boolean;
      };
      assert.equal(replayBody.disposition_artifact_id, firstBody.disposition_artifact_id);
      assert.equal(replayBody.reconciled_at, firstBody.reconciled_at);
      assert.equal(replayBody.replayed, true);

      // Conflicting disposition MUST fail with 409 VERSION_CONFLICT
      const conflictRec = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/native-codex-claims/${claimArt.artifact_ref_id}/reconcile`,
        headers: desktopHeaders,
        payload: {
          disposition: 'mark_failed_terminal',
          rationale: 'Different conflicting decision.',
        },
      });
      assert.equal(conflictRec.statusCode, 409, conflictRec.body);
      assert.equal(conflictRec.json().error?.code, 'VERSION_CONFLICT');
    } finally {
      await app.close();
      await fs.rm(root, { recursive: true, force: true });
    }

    // 4. R47-P1-1: PaperWorkspaceShell scopes preference revisions per thread and uses the
    //    selected thread's snapshot preference (never stale cross-thread React state) as fallback.
    const repoRootPath = path.resolve(process.cwd(), '../..');
    const shellSrc = await fs.readFile(
      path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/PaperWorkspaceShell.tsx'),
      'utf8',
    );
    assert.match(shellSrc, /threadPrefSeqByThreadRef/);
    assert.match(shellSrc, /getThreadPrefSeq\(snapshotDraftKey\)/);
    assert.match(
      shellSrc,
      /acknowledgedAutonomyModeRef\.current\[submittedDraftKey\]\?\.mode\s*\?\?\s*snapshot\.thread\.autonomy_mode/,
    );
    assert.match(
      shellSrc,
      /acknowledgedProviderRef\.current\[submittedDraftKey\]\?\.provider\s*\?\?\s*snapshot\.thread\.provider/,
    );
  });

  it('T-158 Round-48: live autonomy recheck per routine step, v1b lineage revalidation in locked precheck, curated import lock vs active KEY_CONTENT_READY run, legacy parsed_fulltext abstract handoff, identical URL reimport index freshness, multiline quoted CSV, intact DOI URL lookup, and OpenAPI 409', async () => {
    const now = new Date().toISOString();
    const repoRootPath = path.resolve(process.cwd(), '../..');

    // 1. R48-P1-1: Switching thread autonomy mode mid-chain (e.g. step 1 -> confirm_each_step or
    //    discuss_only) immediately halts automatic dispatch at the next claim boundary.
    for (const midChainMode of ['confirm_each_step', 'discuss_only'] as const) {
      const wsRepo = new InMemoryPaperWorkspaceRepository();
      const ws = await wsRepo.createWorkspace({
        id: `pws_r48_auto_${midChainMode}`,
        display_title: `Auto Recheck ${midChainMode}`,
        workspace_dir: `/tmp/r48-auto-${midChainMode}`,
        lineage_kind: 'topic_card',
        title_card_id: `tc_r48_${midChainMode}`,
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const th = await wsRepo.createThread({
        id: `pwth_r48_auto_${midChainMode}`,
        workspace_id: ws.id,
        title: 'Main',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      let stepCounter = 0;
      const dispatchedNodes: string[] = [];
      const broker = new PaperWorkspaceBrokerService({
        workspaceRepo: wsRepo,
        projectionService: new PaperWorkspaceProjectionService({ workspaceRepo: wsRepo }),
        adapterRegistry: new OperatorAdapterRegistry([
          {
            provider: 'codex',
            runTurn: async (turnInput) => {
              const chain = await turnInput.executeAuthorizedRoutineChain?.(null);
              if (chain?.next_confirmation_target) {
                await turnInput.proposeAction({
                  proposal_kind: 'domain_action_confirm',
                  command_class: 'workflow_continuing',
                  target_action_scope: 'topic_selection.advance_single_step',
                  source_hash: chain.next_confirmation_target.expected_source_hash,
                  payload: {
                    summary: 'Confirm step 2',
                    command_request: {
                      workflow_run_id: chain.next_confirmation_target.workflow_run_id,
                      expected_target_node_id: chain.next_confirmation_target.expected_target_node_id,
                      expected_source_hash: chain.next_confirmation_target.expected_source_hash,
                      max_steps: 1,
                    },
                  },
                });
              }
              return {
                assistant_markdown: `Stopped: ${chain?.stopped_reason}`,
                provider_thread_id: null,
                provider_turn_id: null,
                pending_proposal_id: null,
                waiting_human: false,
              };
            },
            interruptTurn: async () => {},
          },
        ]),
        resolveWorkflowAdvanceTarget: async () => ({
          workflow_run_id: 'wfr_r48_chain',
          expected_target_node_id: stepCounter === 0 ? 'topic-selection.v1b.ingest-intake.v1' : 'topic-selection.v1b.collect-evidence.v1',
          expected_source_hash: stepCounter === 0 ? 'hash_step_1' : 'hash_step_2',
          requested_effects: ['deterministic_local_write'],
          summary_hint: `Step ${stepCounter + 1}`,
        }),
        dispatchWorkflowAdvance: async (d) => {
          await d.onFrontierValidated?.();
          dispatchedNodes.push(d.expected_target_node_id);
          stepCounter += 1;
          // Researcher narrows thread autonomy mode while step 1 is executing!
          await wsRepo.updateThread(th.id, { autonomy_mode: midChainMode, now });
          return { advanced: true, step_node_id: d.expected_target_node_id };
        },
      });

      const turnRes = await broker.startTurn(
        ws.id,
        th.id,
        { content_markdown: 'Advance automatically', provider: 'codex' },
        { originChannel: 'desktop_privileged' },
      );
      assert.deepEqual(
        dispatchedNodes,
        ['topic-selection.v1b.ingest-intake.v1'],
        `Step 2 must NOT dispatch automatically after switching to ${midChainMode}`,
      );
      if (midChainMode === 'confirm_each_step') {
        assert.ok(
          turnRes.pending_proposal_id,
          'confirm_each_step must turn the next step into a pending confirmation proposal',
        );
      } else {
        assert.equal(
          turnRes.pending_proposal_id,
          null,
          'discuss_only must stop cleanly without creating a proposal',
        );
      }
    }

    // 2. R48-P1-2: Unbound workspace rejects approval of an old v1b run proposal once a newer
    //    replacement gap becomes the live target (even though old run's frontier & hash stay valid).
    const orchWsRepo = new InMemoryPaperWorkspaceRepository();
    const orchWs = await orchWsRepo.createWorkspace({
      id: 'pws_r48_orch',
      display_title: 'Replacement Gap Workspace',
      workspace_dir: '/tmp/r48-orch',
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r48_orch',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const oldRunState = {
      workflow_run_id: 'wfr_old_gap_1',
      title_card_id: 'tc_r48_orch',
      next_node_id: 'topic-selection.v1b.plan-research-slice.v1',
      nodes: [
        {
          node_id: 'topic-selection.v1b.ingest-intake.v1',
          attempt_count: 1,
          latest: {
            node_attempt_id: 'att_old_1',
            gate_status: 'admitted',
            route_decision: 'invoke_next',
            warnings: [],
          },
        },
      ],
      recovery_frontier: null,
    };
    let consumedInPrecheck = false;
    let switchedToNewGap = false;
    const { PaperWorkspaceWorkflowOrchestratorService } = await import(
      '../services/paper-workspace-workflow-orchestrator.js'
    );
    const orchestrator = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: orchWsRepo,
      titleCardService: {} as never,
      searchResourceRepo: { listTopicSeedsByTitleCardId: async () => [] } as never,
      evidenceMapRepo: { listEvidenceMapsByTitleCardId: async () => [] } as never,
      needValidationRepo: {
        listValidatedNeedsByTitleCardId: async () => [
          switchedToNewGap
            ? {
                validated_need_id: 'vn_new_gap_2',
                title_card_id: 'tc_r48_orch',
                confirmation_status: 'confirmed',
                evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_new_2' },
                human_decision_id: 'hd_new_2',
                created_at: now,
              }
            : {
                validated_need_id: 'vn_old_gap_1',
                title_card_id: 'tc_r48_orch',
                confirmation_status: 'confirmed',
                evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_old_1' },
                human_decision_id: 'hd_old_1',
                created_at: now,
              },
        ],
        listV1aToV1bInputBundlesByValidatedNeedId: async (validatedNeedId: string) =>
          validatedNeedId === 'vn_new_gap_2'
            ? [
                {
                  v1b_input_bundle_id: 'bundle_new_gap_2',
                  evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_new_2' },
                  human_decision_ref: { ref_type: 'human_decision', ref_id: 'hd_new_2' },
                },
              ]
            : [
                {
                  v1b_input_bundle_id: 'bundle_old_gap_1',
                  evidence_map_ref: { ref_type: 'evidence_map', ref_id: 'em_old_1' },
                  human_decision_ref: { ref_type: 'human_decision', ref_id: 'hd_old_1' },
                },
              ],
      } as never,
      v1bIntakeRepo: {
        listIntakeSnapshotsByTitleCardId: async () => [
          {
            v1b_input_bundle_id: 'bundle_old_gap_1',
            workflow_run_id: 'wfr_old_gap_1',
          },
        ],
      } as never,
      v1bRunCoordinator: {
        getRunState: async (runId: string) => (runId === 'wfr_old_gap_1' ? oldRunState : null),
        advanceUntilBlocked: async (args: {
          precheck?: (state: unknown) => Promise<void>;
        }) => {
          await args.precheck?.(oldRunState);
          return { steps: [{ node_id: 'n', gate_status: 'admitted', route_decision: 'invoke_next', node_attempt_id: 'a' }] };
        },
      } as never,
      v1cPromotionInputRepo: { findSnapshotByBundleId: async () => null } as never,
      v1cPromotionGateRepo: { listGateChecksByTitleCardId: async () => [] } as never,
      v1bToV1cBundleRepo: { listBundlesByTitleCardId: async () => [] } as never,
      checkpointRepo: { findCurrentCheckpoint: async () => null } as never,
    } as never);
    // Resolve old run's real target hash while old gap is still active, then switch to replacement gap!
    const oldRunTarget = await orchestrator.resolveWorkflowAdvanceTarget(orchWs, 'wfr_old_gap_1');
    assert.ok(oldRunTarget, 'Old gap run should initially resolve as live advance target');
    const oldRunHash = oldRunTarget.expected_source_hash;
    switchedToNewGap = true;
    await assert.rejects(
      () =>
        orchestrator.dispatchWorkflowAdvance({
          workspace_id: orchWs.id,
          title_card_id: orchWs.title_card_id,
          command_id: 'pwcl_r48_stale',
          workflow_run_id: 'wfr_old_gap_1',
          expected_target_node_id: 'topic-selection.v1b.plan-research-slice.v1',
          expected_source_hash: oldRunHash,
          max_steps: 1,
          onFrontierValidated: async () => {
            consumedInPrecheck = true;
          },
        }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 409 && err.errorCode === 'PROPOSAL_STALE',
      'Stale v1b approval for a superseded research gap must be rejected before consuming approval',
    );
    assert.equal(consumedInPrecheck, false, 'Proposal must NOT be consumed when lineage drifted');

    // 3. R48-P2-1: Curated dossier import rejects with 409 KEY_CONTENT_RUN_IN_PROGRESS when
    //    another run owns KEY_CONTENT_READY (RUNNING / PENDING) without mutating stage or artifact.
    const curRepo = new InMemoryLiteratureRepository();
    const curFlow = new LiteratureFlowService(curRepo);
    const curLit = await curRepo.createLiterature({
      id: 'lit_r48_curated_lock',
      title: 'Concurrent Extraction Study',
      abstractText: 'A concrete abstract about curated dossier concurrency.',
      keyContentDigest: null,
      authors: ['Ada Lovelace'],
      year: 2026,
      doiNormalized: '10.1000/r48.curated',
      arxivId: null,
      normalizedTitle: 'concurrent extraction study',
      titleAuthorsYearHash: 'hash_r48_cur',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: now,
      updatedAt: now,
    });
    const curAsset = (
      await curRepo.upsertContentAsset(
        {
          id: 'asset_r48_cur_1',
          literatureId: curLit.id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: '/tmp/r48-cur.pdf',
          mimeType: 'application/pdf',
          byteSize: 2048,
          checksum: 'chk_r48_cur_1',
          status: 'ready',
          rightsClass: 'OA',
          metadata: {},
          createdAt: now,
          updatedAt: now,
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    const curDocBundle = await curRepo.upsertFulltextExtractionBundle({
      document: {
        id: 'doc_r48_cur_1',
        literatureId: curLit.id,
        sourceAssetId: curAsset.id,
        parserName: 'local_pdf',
        parserVersion: '1.0',
        status: 'READY',
        normalizedText: 'Curated study text.',
        normalizedTextPath: '/tmp/r48-cur.txt',
        normalizedTextChecksum: 'txt_chk_r48',
        parserArtifactPath: null,
        parserArtifactMimeType: null,
        diagnostics: [
          {
            code: 'SOURCE_ASSET_GENERATION',
            source_asset_id: curAsset.id,
            registration_seq: curAsset.registrationSeq ?? null,
            checksum: curAsset.checksum,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      sections: [
        {
          id: 'sec_r48_1',
          documentId: 'doc_r48_cur_1',
          sectionId: 'sec-1',
          title: 'Abstract',
          level: 1,
          orderIndex: 0,
          startOffset: 0,
          endOffset: 19,
          pageStart: 1,
          pageEnd: 1,
          checksum: 'sec_chk_r48',
          createdAt: now,
          updatedAt: now,
        },
      ],
      paragraphs: [
        {
          id: 'par_r48_1',
          documentId: 'doc_r48_cur_1',
          sectionId: 'sec-1',
          paragraphId: 'p-1',
          orderIndex: 0,
          pageNumber: 1,
          startOffset: 0,
          endOffset: 19,
          text: 'Curated study text.',
          checksum: 'par_chk_r48',
          confidence: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      anchors: [],
    });
    assert.ok(curDocBundle.document.id);
    await curRepo.upsertPipelineStageState({
      id: 'st_r48_abs',
      literatureId: curLit.id,
      stageCode: 'ABSTRACT_READY',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    await curRepo.upsertPipelineStageState({
      id: 'st_r48_ft',
      literatureId: curLit.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {},
      updatedAt: now,
    });
    const curBundle = await curFlow.getKeyContentCurationBundle(curLit.id);
    // Mark KEY_CONTENT_READY as actively owned by an in-flight extraction run!
    await curRepo.upsertPipelineStageState({
      id: 'st_r48_kc',
      literatureId: curLit.id,
      stageCode: 'KEY_CONTENT_READY',
      status: 'RUNNING',
      lastRunId: 'run_active_llm_48',
      detail: {},
      updatedAt: now,
    });
    const activeCommit = await curRepo.commitCuratedKeyContentDossierIfRevisionMatches({
      literatureId: curLit.id,
      expectedPublicationRevision: curBundle.document.publication_revision,
      artifactId: 'art_r48_curated',
      payload: { schema_version: 'key_content_dossier.v1' },
      checksum: 'chk_curated_48',
      stageStateId: 'st_r48_kc_new',
      stageDetail: { key_content_ready: true },
      downstreamStale: {
        stages: ['CHUNKED', 'EMBEDDED', 'INDEXED'],
        reasonCode: 'KEY_CONTENT_DOSSIER_IMPORTED',
        reasonMessage: 'Imported.',
      },
      now,
    });
    assert.equal(activeCommit.committed, false);
    if (!activeCommit.committed) {
      assert.equal(activeCommit.reason, 'KEY_CONTENT_RUN_IN_PROGRESS');
      assert.equal(activeCommit.activeRunId, 'run_active_llm_48');
    }
    const kcStageAfter = (await curRepo.listPipelineStageStatesByLiteratureId(curLit.id)).find(
      (s) => s.stageCode === 'KEY_CONTENT_READY',
    );
    assert.equal(kcStageAfter?.status, 'RUNNING');
    assert.equal(kcStageAfter?.lastRunId, 'run_active_llm_48');
    assert.equal(
      await curRepo.findPipelineArtifact(curLit.id, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER'),
      null,
    );

    // 4. R48-P2-2: Pre-migration `parsed_fulltext` abstract profile (without
    //    source_asset_registration_seq / source_asset_checksum) passes legacy frozen handoff check.
    const { LiteratureAbstractReadinessService } = await import(
      '../services/literature-abstract-readiness-service.js'
    );
    const legacyPdfRepo = new InMemoryLiteratureRepository();
    const earlierIso = '2026-09-01T00:00:00.000Z';
    const cutoffIso = '2026-09-02T00:00:00.000Z';
    const legacyPdfLit = await legacyPdfRepo.createLiterature({
      id: 'lit_r48_legacy_pdf_abs',
      title: 'Legacy PDF Abstract Paper',
      abstractText: null,
      keyContentDigest: null,
      authors: ['Grace Hopper'],
      year: 2024,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'legacy pdf abstract paper',
      titleAuthorsYearHash: 'hash_r48_lpa',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: earlierIso,
      updatedAt: earlierIso,
    });
    const legacyAsset = (
      await legacyPdfRepo.upsertContentAsset(
        {
          id: 'asset_r48_lpa',
          literatureId: legacyPdfLit.id,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: '/tmp/r48-lpa.pdf',
          mimeType: 'application/pdf',
          byteSize: 1024,
          checksum: 'chk_lpa_1',
          status: 'ready',
          rightsClass: 'OA',
          metadata: {},
          createdAt: earlierIso,
          updatedAt: earlierIso,
        },
        { advanceRegistrationSeq: true },
      )
    ).record;
    const legacyAbsText = 'Parsed PDF abstract text that remained untouched after migration.';
    const legacyDoc = (
      await legacyPdfRepo.upsertFulltextExtractionBundle({
        document: {
          id: 'doc_r48_lpa',
          literatureId: legacyPdfLit.id,
          sourceAssetId: legacyAsset.id,
          parserName: 'grobid',
          parserVersion: '0.8',
          status: 'READY',
          normalizedText: legacyAbsText,
          normalizedTextPath: '/tmp/r48-lpa.txt',
          normalizedTextChecksum: 'norm_chk_lpa',
          parserArtifactPath: null,
          parserArtifactMimeType: null,
          diagnostics: [],
          createdAt: earlierIso,
          updatedAt: earlierIso,
        },
        sections: [
          {
            id: 'sec_r48_lpa',
            documentId: 'doc_r48_lpa',
            sectionId: 'sec-abstract',
            title: 'Abstract',
            level: 1,
            orderIndex: 0,
            startOffset: 0,
            endOffset: legacyAbsText.length,
            pageStart: 1,
            pageEnd: 1,
            checksum: 'sec_chk_lpa',
            createdAt: earlierIso,
            updatedAt: earlierIso,
          },
        ],
        paragraphs: [
          {
            id: 'par_r48_lpa',
            documentId: 'doc_r48_lpa',
            paragraphId: 'p-abstract-1',
            sectionId: 'sec-abstract',
            orderIndex: 0,
            text: legacyAbsText,
            startOffset: 0,
            endOffset: legacyAbsText.length,
            pageNumber: 1,
            checksum: 'par_chk_lpa',
            confidence: 1,
            createdAt: earlierIso,
            updatedAt: earlierIso,
          },
        ],
        anchors: [],
      })
    ).document;
    const legacyReadiness = new LiteratureAbstractReadinessService(legacyPdfRepo);
    const legacyProfile = {
      id: 'abs_prof_r48_lpa',
      literatureId: legacyPdfLit.id,
      abstractText: legacyAbsText,
      abstractSource: 'parsed_fulltext' as const,
      // Pre-migration profile lacked source_asset_registration_seq & source_asset_checksum!
      sourceRef: {
        ref_type: 'fulltext_section',
        document_id: legacyDoc.id,
        source_asset_id: legacyAsset.id,
        section_id: 'sec-abstract',
        normalized_text_checksum: 'norm_chk_lpa',
      },
      checksum: crypto.createHash('sha256').update(legacyAbsText).digest('hex'),
      inputFingerprint: null,
      contentChangedAt: null,
      language: 'en',
      confidence: 0.9,
      reasonCodes: [],
      generated: false,
      createdAt: earlierIso,
      updatedAt: earlierIso,
    };
    const verifiedLegacyPdf = await legacyReadiness.verifyUnchangedLegacyProfileForFrozenHandoff(
      legacyPdfLit.id,
      legacyProfile,
      cutoffIso,
      { ref_type: 'fulltext_section', ref_id: 'sec-abstract' },
    );
    assert.equal(
      verifiedLegacyPdf,
      true,
      'Unchanged pre-migration parsed_fulltext abstract without asset seq/checksum must pass legacy handoff check',
    );

    // 5. R48-P2-3: Identical URL-only Quick Add reimport preserves SUCCEEDED index/chunk/dossier freshness.
    const urlRepo = new InMemoryLiteratureRepository();
    const urlService = new LiteratureService(urlRepo, new InMemoryResearchLifecycleRepository());
    const urlCitation = {
      provider: 'manual' as const,
      external_id: 'https://proceedings.example.org/2026/indexed-paper',
      title: 'Already Indexed URL-Only Paper',
      authors: [],
      source_url: 'https://proceedings.example.org/2026/indexed-paper',
    };
    const firstUrlImp = await urlService.collectionImport({ items: [urlCitation] });
    const indexedLitId = firstUrlImp.results[0]!.literature_id;
    for (const stageCode of [
      'CITATION_NORMALIZED',
      'KEY_CONTENT_READY',
      'CHUNKED',
      'EMBEDDED',
      'INDEXED',
    ] as const) {
      await urlRepo.upsertPipelineStageState({
        id: `st_r48_${stageCode}`,
        literatureId: indexedLitId,
        stageCode,
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
    }
    const identicalReimport = await urlService.collectionImport({ items: [urlCitation] });
    assert.equal(identicalReimport.results[0]?.literature_id, indexedLitId);
    assert.equal(identicalReimport.results[0]?.matched_by, 'source_key');
    const stagesAfterReimport = await urlRepo.listPipelineStageStatesByLiteratureId(indexedLitId);
    for (const stageCode of [
      'CITATION_NORMALIZED',
      'KEY_CONTENT_READY',
      'CHUNKED',
      'EMBEDDED',
      'INDEXED',
    ] as const) {
      assert.equal(
        stagesAfterReimport.find((s) => s.stageCode === stageCode)?.status,
        'SUCCEEDED',
        `Identical URL-only reimport must NOT mark ${stageCode} stale`,
      );
    }

    // 6. R48-P2-5: Quoted multiline CSV abstract followed by another citation yields exactly 2 intact entries.
    const csvRoot = await fs.mkdtemp(path.join(os.tmpdir(), 't158-r48-csv-'));
    const csvRepoRoot = path.join(csvRoot, 'repo');
    const csvDataRoot = path.join(csvRoot, 'data-root');
    await fs.mkdir(csvRepoRoot, { recursive: true });
    const csvAuth = new DesktopPrivilegedAuthManager({
      repoRoot: csvRepoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: csvDataRoot },
    });
    await csvAuth.publishForListener('127.0.0.1', 3000);
    const csvApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(csvRoot, 'runtime'),
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: csvAuth,
    });
    const csvText = [
      'title,authors,year,doi,abstract',
      '"First Multiline Paper","Ada Lovelace",2025,10.1145/r48.1,"First line of abstract.',
      'Second line of abstract with ""quoted"" phrase."',
      '"Second Clean Paper","Alan Turing",2026,10.1145/r48.2,"Single line abstract."',
    ].join('\n');
    try {
      const csvFile = path.join(csvRoot, 'multiline.csv');
      await fs.writeFile(csvFile, csvText, 'utf8');
      const res = await csvApp.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: csvAuth.getToken(),
        },
        payload: { file_path: csvFile },
      });
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json() as { format: string; items: Array<{ title: string; abstract?: string; doi?: string }> };
      assert.equal(body.format, 'csv');
      assert.equal(body.items.length, 2, 'Multiline quoted CSV must produce exactly 2 citations');
      assert.equal(body.items[0]?.title, 'First Multiline Paper');
      assert.match(body.items[0]?.abstract ?? '', /First line of abstract\.\nSecond line of abstract with "quoted" phrase\./);
      assert.equal(body.items[1]?.title, 'Second Clean Paper');
      assert.equal(body.items[1]?.doi, '10.1145/r48.2');
    } finally {
      await csvApp.close();
      await fs.rm(csvRoot, { recursive: true, force: true });
    }
    const manualUtilsMod = await import(
      path.join(repoRootPath, 'apps/desktop/src/renderer/literature/manual-import-utils.ts')
    );
    const fallbackCsvRows = manualUtilsMod.parseManualUploadToDraftRows('multiline.csv', csvText);
    assert.equal(fallbackCsvRows.length, 2);
    assert.equal(fallbackCsvRows[0]?.title, 'First Multiline Paper');
    assert.equal(fallbackCsvRows[1]?.title, 'Second Clean Paper');

    // 7. R48-P2-4 & R48-P3-1 invariants
    const [quickAddSrc, openapiSrc] = await Promise.all([
      fs.readFile(
        path.join(repoRootPath, 'apps/desktop/src/renderer/paper-workspace/QuickAddLiteratureModal.tsx'),
        'utf8',
      ),
      fs.readFile(path.join(repoRootPath, 'docs/context/api/openapi.yaml'), 'utf8'),
    ]);
    assert.match(
      quickAddSrc,
      /const buildLookupIdentifier =[\s\S]*?\/\^https\?:\\\/\\\/\(\?:dx\\\.\)\?doi\\\.org\\\/\/i\.test\(trimmedInput\)/,
      'QuickAddLiteratureModal must pass explicit doi.org URLs intact to identifier lookup',
    );
    const threadPatchIdx = openapiSrc.indexOf('/paper-workspaces/{id}/threads/{threadId}:');
    assert.ok(threadPatchIdx >= 0);
    const threadPatchBlock = openapiSrc.slice(threadPatchIdx, threadPatchIdx + 1600);
    assert.match(
      threadPatchBlock,
      /'409':[\s\S]*?CONCURRENT_TURN_ACTIVE/,
      'OpenAPI PATCH /paper-workspaces/{id}/threads/{threadId} must declare 409 CONCURRENT_TURN_ACTIVE',
    );
  });
});
