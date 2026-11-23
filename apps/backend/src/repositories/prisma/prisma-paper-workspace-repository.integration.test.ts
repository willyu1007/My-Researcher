import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, describe, it } from 'node:test';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPaperWorkspaceRepository } from './prisma-paper-workspace-repository.js';
import {
  PostgresWriterLeaseManager,
  withWriterEpochFence,
} from './writer-lease.js';

const databaseUrl = process.env.DATABASE_URL;
const RUN_PAPER_WORKSPACE_PRISMA_TEST =
  process.env.RUN_PAPER_WORKSPACE_PRISMA_TEST === '1' && Boolean(databaseUrl);

describe(
  'PrismaPaperWorkspaceRepository & PostgresWriterLeaseManager (PostgreSQL)',
  {
    skip: RUN_PAPER_WORKSPACE_PRISMA_TEST
      ? false
      : 'set RUN_PAPER_WORKSPACE_PRISMA_TEST=1 with DATABASE_URL to run',
  },
  () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const createdWorkspaceIds: string[] = [];

  after(async () => {
    for (const id of createdWorkspaceIds) {
      await prisma.paperWorkspace.deleteMany({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('enforces single-writer fail-fast lease, monotonic epoch takeover, and FOR SHARE fence', async () => {
    const leaseA = new PostgresWriterLeaseManager({
      connectionString: databaseUrl!,
      prisma,
      keepaliveIntervalMs: 0,
    });
    const leaseB = new PostgresWriterLeaseManager({
      connectionString: databaseUrl!,
      prisma,
      keepaliveIntervalMs: 0,
    });

    try {
      const epochA = await leaseA.acquireOrFailFast();
      assert.ok(epochA >= 1n);

      // Second writer must fail-fast before doing any work
      await assert.rejects(
        () => leaseB.acquireOrFailFast(),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_DB_WRITER_ALREADY_ACTIVE',
      );

      // Fenced write under healthy leaseA succeeds
      const fencedEpoch = await withWriterEpochFence(
        prisma,
        async (tx) => {
          const row = await tx.paperWorkspaceWriterLease.findUniqueOrThrow({
            where: { id: 'singleton' },
          });
          return row.writerEpoch;
        },
        { leaseManager: leaseA, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
      assert.equal(fencedEpoch, epochA);

      // Release leaseA -> leaseB takes over and strictly increments writerEpoch
      await leaseA.release();
      const epochB = await leaseB.acquireOrFailFast();
      assert.equal(epochB, epochA + 1n);

      // leaseA can no longer commit fenced writes
      await assert.rejects(
        () =>
          withWriterEpochFence(prisma, async () => 'should-fail', {
            leaseManager: leaseA,
          }),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
      );
    } finally {
      await leaseA.release();
      await leaseB.release();
    }
  });

  it('enforces pw_topic_card_uq partial unique, pwcl_active_mutex_uq, and REPEATABLE READ snapshot', async () => {
    const lease = new PostgresWriterLeaseManager({
      connectionString: databaseUrl!,
      prisma,
      keepaliveIntervalMs: 0,
    });
    await lease.acquireOrFailFast();
    const repo = new PrismaPaperWorkspaceRepository(prisma, lease);
    const suffix = crypto.randomUUID().slice(0, 8);
    const sharedTitleCardId = `tc_shared_${suffix}`;
    const now = new Date().toISOString();

    try {
      const wsTopic = await repo.createWorkspace({
        id: `pw_tc_${suffix}`,
        display_title: 'Topic Card Workspace',
        workspace_dir: `/tmp/pw_pg_test_${suffix}/topic`,
        shelf_status: 'active',
        lineage_kind: 'topic_card',
        title_card_id: sharedTitleCardId,
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      createdWorkspaceIds.push(wsTopic.id);

      // Duplicate topic_card for same titleCardId must fail
      await assert.rejects(
        () =>
          repo.createWorkspace({
            id: `pw_tc_dup_${suffix}`,
            display_title: 'Duplicate Topic Card',
            workspace_dir: `/tmp/pw_pg_test_${suffix}/topic2`,
            shelf_status: 'active',
            lineage_kind: 'topic_card',
            title_card_id: sharedTitleCardId,
            default_provider: 'codex',
            default_autonomy_mode: 'stop_at_human_gates',
            now,
          }),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'VERSION_CONFLICT',
      );

      // Promoted bridge sharing the SAME titleCardId MUST SUCCEED (partial unique exemption!)
      const wsBridge = await repo.createWorkspace({
        id: `pw_br_${suffix}`,
        display_title: 'Promoted Bridge Sharing TitleCard',
        workspace_dir: `/tmp/pw_pg_test_${suffix}/bridge`,
        shelf_status: 'active',
        lineage_kind: 'promoted_bridge',
        title_card_id: sharedTitleCardId,
        accepted_bridge_id: `bridge_${suffix}`,
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        now,
      });
      createdWorkspaceIds.push(wsBridge.id);

      const thread = await repo.createThread({
        id: `pwt_${suffix}`,
        workspace_id: wsTopic.id,
        title: 'Main Thread',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      const run = await repo.createOperatorRun({
        id: `pwor_${suffix}`,
        workspace_id: wsTopic.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'running',
        now,
      });

      // CommandLedger active mutex blocks concurrent same (workspace, scope, sourceHash)
      await repo.createCommandLedger({
        id: `pwcl_1_${suffix}`,
        operator_run_id: run.id,
        workspace_id: wsTopic.id,
        thread_id: thread.id,
        action_scope: 'topic_selection.advance',
        target_source_hash: `hash_${suffix}`,
        idempotency_key: `key_1_${suffix}`,
        canonical_request: { a: 1 },
        request_hash: 'rh_1',
        now,
      });
      await assert.rejects(
        () =>
          repo.createCommandLedger({
            id: `pwcl_2_${suffix}`,
            operator_run_id: run.id,
            workspace_id: wsTopic.id,
            thread_id: thread.id,
            action_scope: 'topic_selection.advance',
            target_source_hash: `hash_${suffix}`,
            idempotency_key: `key_2_${suffix}`,
            canonical_request: { a: 1 },
            request_hash: 'rh_1',
            now,
          }),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'CONCURRENT_ADVANCE',
      );

      // Materialized event + REPEATABLE READ READ ONLY snapshot consistency
      await repo.appendThreadEvent({
        thread_id: thread.id,
        operator_run_id: run.id,
        event_type: 'assistant_message_committed',
        payload: { ok: true },
        materialize: {
          run_id: run.id,
          run_status: 'completed',
          partial_assistant_text: 'Done!',
          ended_at: now,
          thread_status: 'idle',
          clear_active_run: true,
          message: {
            id: `pwm_${suffix}`,
            operator_run_id: run.id,
            role: 'assistant',
            content_markdown: 'Done!',
          },
        },
        now,
      });

      const snapshot = await repo.getThreadSnapshotConsistent(wsTopic.id, thread.id);
      assert.ok(snapshot);
      assert.equal(snapshot.snapshot_seq, 1);
      assert.equal(snapshot.messages.length, 1);
      assert.equal(snapshot.messages[0].content_markdown, 'Done!');
      assert.equal(snapshot.active_run, null);
    } finally {
      await lease.release();
    }
  });
});
