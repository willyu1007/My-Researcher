import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, describe, it } from 'node:test';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPaperWorkspaceRepository } from './prisma-paper-workspace-repository.js';
import { PrismaTopicSelectionEvidenceMapRepository } from './prisma-topic-selection-evidence-map-repository.js';
import { PrismaTopicSelectionResearchCheckpointRepository } from './prisma-topic-selection-research-checkpoint-repository.js';
import { TopicSelectionResearchCheckpointCurrentConflictError } from '../topic-selection-research-checkpoint.repository.js';
import { PrismaLiteratureContentStore } from './literature/prisma-literature-content-store.js';
import { PrismaLiteratureRepository } from './prisma-literature-repository.js';
import {
  acquireCheckpointObjectionLock,
  PostgresWriterLeaseManager,
  setActiveWriterLeaseManager,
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

  it('retires prior ready/current evidence map on new publication, fences native Prisma mutations, and allocates registrationSeq', async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const titleCardId = `tc_em_${suffix}`;
    const litId = `lit_reg_${suffix}`;
    const now = new Date();
    const nowIso = now.toISOString();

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
      await leaseA.acquireOrFailFast();
      setActiveWriterLeaseManager(leaseA);

      await prisma.titleCard.create({
        data: {
          id: titleCardId,
          workingTitle: 'Evidence Map Head Test',
          brief: 'Test one-head retirement',
          status: 'active',
          basketUpdatedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });

      const evRepo = new PrismaTopicSelectionEvidenceMapRepository(prisma);
      const ref = (refType: string, refId: string) => ({
        ref_type: refType as 'search_run',
        ref_id: refId,
        title_card_id: titleCardId,
        version_id: null,
      });
      const baseMap = (id: string) => ({
        evidence_map: {
          evidence_map_id: id,
          workspace_id: null,
          title_card_id: titleCardId,
          evidence_map_version: '1.0',
          status: 'ready' as const,
          review_status: 'draft' as const,
          freshness_status: 'current' as const,
          search_run_ref: ref('search_run', `sr_${id}`),
          search_plan_ref: ref('search_plan', `sp_${id}`),
          literature_snapshot_ref: ref('literature_snapshot', `ls_${id}`),
          unit_count: 0,
          support_unit_count: 0,
          challenge_unit_count: 0,
          baseline_unit_count: 0,
          context_unit_count: 0,
          digest_payload: {},
          stale_reason_codes: [],
          input_snapshot_id: null,
          workflow_run_id: null,
          gate_result_id: null,
          transition_attempt_id: null,
          trace_snapshot_id: null,
          artifact_refs: [],
          predecessor_evidence_map_ref: null,
          successor_evidence_map_ref: null,
          material_evidence_delta_ref: null,
          lineage_revision: 0 as const,
          created_by: 'system' as const,
          created_at: nowIso,
        },
        evidence_units: [],
        typed_links: [],
        clusters: [],
        patterns: [],
        conflict_sets: [],
      });

      // P1-6 + R3-P1-4: Publishing a second ready/current EvidenceMap atomically retires the first
      // AND transitions live (open/executing) Arena sessions to superseded while retiring terminal
      // (blocked/synthesized) Arena sessions in-place without violating tsras_current_chk.
      await evRepo.createEvidenceMapWithRecords(baseMap(`em_1_${suffix}`));
      const hash64 = 'a'.repeat(64);
      const openArenaId = `arena_open_${suffix}`;
      const synthArenaId = `arena_synth_${suffix}`;
      await prisma.topicSelectionResearchArenaSession.create({
        data: {
          id: openArenaId,
          schemaVersion: 'TopicSelectionResearchArenaSession@v1',
          sessionKey: `sk_open_${suffix}`,
          currentArenaKey: `ck_open_${suffix}`,
          titleCardId,
          arenaKind: 'evidence_landscape',
          targetRefType: 'evidence_map',
          targetRefId: `em_1_${suffix}`,
          inputSnapshotId: `in_open_${suffix}`,
          inputSnapshotHash: hash64,
          participantPlanHash: hash64,
          participantRoles: ['opportunity_scout', 'synthesis_arbiter'],
          executionPlanRef: { plan: 'v1' },
          status: 'open',
          loopDeltaRefs: [],
          supportOnly: true,
          createdBy: 'system',
          createdAt: now,
          updatedAt: now,
        },
      });
      await prisma.topicSelectionResearchArenaSession.create({
        data: {
          id: synthArenaId,
          schemaVersion: 'TopicSelectionResearchArenaSession@v1',
          sessionKey: `sk_synth_${suffix}`,
          currentArenaKey: `ck_synth_${suffix}`,
          titleCardId,
          arenaKind: 'gap_portfolio',
          targetRefType: 'evidence_map',
          targetRefId: `em_1_${suffix}`,
          inputSnapshotId: `in_synth_${suffix}`,
          inputSnapshotHash: hash64,
          participantPlanHash: hash64,
          participantRoles: ['opportunity_scout', 'synthesis_arbiter'],
          executionPlanRef: { plan: 'v1' },
          status: 'synthesized',
          terminationReason: 'recommendation_ready',
          loopTranscriptRef: { ref_id: `tr_${suffix}` },
          loopTranscriptHash: hash64,
          loopDeltaRefs: [],
          supportOnly: true,
          createdBy: 'system',
          createdAt: now,
          updatedAt: now,
          synthesizedAt: now,
        },
      });

      // R10-P2-1: Create a pending evidence_landscape checkpoint pointing to em_1 BEFORE em_2 publishes
      const ckptRepo = new PrismaTopicSelectionResearchCheckpointRepository(prisma);
      const staleCkptId = `ckpt_r10_ev_${suffix}`;
      await ckptRepo.replaceCurrentCheckpoint({
        research_checkpoint_id: staleCkptId,
        checkpoint_key: `ck_r10_ev_${suffix}`,
        current_checkpoint_key: `${titleCardId}:evidence_landscape`,
        workspace_id: null,
        title_card_id: titleCardId,
        checkpoint_kind: 'evidence_landscape',
        contract_version: 'v1',
        provenance_class: 'native',
        policy_version_id: null,
        target_ref: { ref_type: 'evidence_map', ref_id: `em_1_${suffix}`, title_card_id: titleCardId },
        target_snapshot_hash: hash64,
        packet_hash: hash64,
        input_snapshot_id: `in_ev_ckpt_${suffix}`,
        source_refs: [],
        allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
        required_action_refs: [],
        decision_authority_ref: null,
        status: 'pending',
        supersedes_checkpoint_id: null,
        superseded_by_checkpoint_id: null,
        created_at: nowIso,
        updated_at: nowIso,
        decided_at: null,
        superseded_at: null,
      });

      await evRepo.createEvidenceMapWithRecords(baseMap(`em_2_${suffix}`));
      const firstRow = await prisma.topicSelectionEvidenceMap.findUniqueOrThrow({
        where: { id: `em_1_${suffix}` },
      });
      const secondRow = await prisma.topicSelectionEvidenceMap.findUniqueOrThrow({
        where: { id: `em_2_${suffix}` },
      });
      assert.equal(firstRow.freshnessStatus, 'stale');
      assert.equal(firstRow.retiredByEvidenceMapId, `em_2_${suffix}`);
      assert.equal(secondRow.status, 'ready');
      assert.equal(secondRow.freshnessStatus, 'current');

      // R10-P1-2: Repository record exposes retired_by_evidence_map_id for verified frozen lineage checks
      const firstRecord = await evRepo.findEvidenceMapById(`em_1_${suffix}`);
      assert.equal(firstRecord?.retired_by_evidence_map_id, `em_2_${suffix}`);
      assert.deepEqual(firstRecord?.stale_reason_codes, ['REPLACED_BY_NEW_EVIDENCE_MAP']);

      // R10-P2-1: Attempting to approve ('advance') the checkpoint backed by retired em_1 fails closed
      // under acquireCheckpointObjectionLock even before a replacement checkpoint is materialized!
      await assert.rejects(
        () =>
          ckptRepo.createDecision({
            checkpoint: {
              research_checkpoint_id: staleCkptId,
              checkpoint_key: `ck_r10_ev_${suffix}`,
              current_checkpoint_key: `${titleCardId}:evidence_landscape`,
              workspace_id: null,
              title_card_id: titleCardId,
              checkpoint_kind: 'evidence_landscape',
              contract_version: 'v1',
              provenance_class: 'native',
              policy_version_id: null,
              target_ref: { ref_type: 'evidence_map', ref_id: `em_1_${suffix}`, title_card_id: titleCardId },
              target_snapshot_hash: hash64,
              packet_hash: hash64,
              input_snapshot_id: `in_ev_ckpt_${suffix}`,
              source_refs: [],
              allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
              required_action_refs: [],
              decision_authority_ref: {
                ref_type: 'research_checkpoint_decision',
                ref_id: `rcd_r10_${suffix}`,
                title_card_id: titleCardId,
              },
              status: 'decided',
              supersedes_checkpoint_id: null,
              superseded_by_checkpoint_id: null,
              created_at: nowIso,
              updated_at: nowIso,
              decided_at: nowIso,
              superseded_at: null,
            },
            decision: {
              research_checkpoint_decision_id: `rcd_r10_${suffix}`,
              decision_key: `dk_r10_${suffix}`,
              research_checkpoint_id: staleCkptId,
              human_confirmed_decision_id: `hcd_r10_${suffix}`,
              workspace_id: null,
              title_card_id: titleCardId,
              checkpoint_kind: 'evidence_landscape',
              decision_kind: 'evidence_landscape_confirmation',
              decision: 'advance',
              actor: { actor_type: 'human', actor_id: 'researcher_r10' },
              confirmed_snapshot_hash: hash64,
              rationale: 'Should fail because em_1 is retired',
              review_payload: {
                review_kind: 'evidence_landscape',
                nearest_work_reviewed: true,
                disconfirming_evidence_reviewed: true,
                source_quality_reviewed: true,
                limitations: [],
              },
              required_action_refs: [],
              loopback_target: null,
              loopback_refs: [],
              created_at: nowIso,
            },
            human_confirmed_decision: {
              human_confirmed_decision_id: `hcd_r10_${suffix}`,
              workspace_id: null,
              title_card_id: titleCardId,
              target_ref: {
                ref_type: 'research_checkpoint',
                ref_id: staleCkptId,
                title_card_id: titleCardId,
              },
              decision_type: 'confirm',
              actor: { actor_type: 'human', actor_id: 'researcher_r10' },
              rationale: 'Should fail because em_1 is retired',
              artifact_refs: [],
              policy_version_id: null,
              resulting_authority_refs: [
                {
                  ref_type: 'research_checkpoint_decision',
                  ref_id: `rcd_r10_${suffix}`,
                  title_card_id: titleCardId,
                },
              ],
              created_at: nowIso,
            },
          }),
        (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
      );

      const openArenaAfter = await prisma.topicSelectionResearchArenaSession.findUniqueOrThrow({
        where: { id: openArenaId },
      });
      assert.equal(openArenaAfter.status, 'superseded');
      assert.ok(openArenaAfter.supersededAt !== null);
      assert.equal(openArenaAfter.currentArenaKey, null);
      assert.equal(openArenaAfter.retiredByEvidenceMapId, `em_2_${suffix}`);

      const synthArenaAfter = await prisma.topicSelectionResearchArenaSession.findUniqueOrThrow({
        where: { id: synthArenaId },
      });
      assert.equal(synthArenaAfter.status, 'synthesized');
      assert.equal(synthArenaAfter.supersededAt, null);
      assert.equal(synthArenaAfter.currentArenaKey, null);
      assert.equal(synthArenaAfter.retiredByEvidenceMapId, `em_2_${suffix}`);

      // P2-5: PrismaLiteratureContentStore allocates monotonic registrationSeq and preserves it on status update
      await prisma.literatureRecord.create({
        data: {
          id: litId,
          title: 'Seq Test Paper',
          authors: ['Alice'],
          normalizedTitle: 'seq test paper',
          rightsClass: 'OA',
          tags: [],
          createdAt: now,
          updatedAt: now,
        },
      });
      const contentStore = new PrismaLiteratureContentStore(prisma);
      const a1 = (
        await contentStore.upsertContentAsset({
          id: `ast_1_${suffix}`,
          literatureId: litId,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: `/tmp/${suffix}/1.pdf`,
          checksum: 'sha1',
          mimeType: 'application/pdf',
          byteSize: 100,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      ).record;
      const a2 = (
        await contentStore.upsertContentAsset({
          id: `ast_2_${suffix}`,
          literatureId: litId,
          assetKind: 'raw_fulltext',
          sourceKind: 'local_path',
          localPath: `/tmp/${suffix}/2.pdf`,
          checksum: 'sha2',
          mimeType: 'application/pdf',
          byteSize: 200,
          rightsClass: 'OA',
          status: 'registered',
          metadata: {},
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      ).record;
      assert.ok(a1.registrationSeq && a2.registrationSeq);
      assert.ok(BigInt(a2.registrationSeq) > BigInt(a1.registrationSeq));

      // Worker status update on a1 preserves registrationSeq
      const a1Updated = (
        await contentStore.upsertContentAsset({
          ...a1,
          status: 'ready',
          updatedAt: '2099-01-01T00:00:00.000Z',
        })
      ).record;
      assert.equal(a1Updated.registrationSeq, a1.registrationSeq);

      // R7-P2-3: Explicit reattachment of unchanged a1 after a2 advances registrationSeq above a2,
      // while a subsequent worker status update keeps that new generation intact.
      const a1Reattached = (
        await contentStore.upsertContentAsset(
          {
            ...a1,
            status: 'registered',
            updatedAt: nowIso,
          },
          { advanceRegistrationSeq: true },
        )
      ).record;
      assert.ok(a1Reattached.registrationSeq);
      assert.ok(BigInt(a1Reattached.registrationSeq) > BigInt(a2.registrationSeq));
      const a1WorkerAfterReattach = (
        await contentStore.upsertContentAsset({
          ...a1Reattached,
          status: 'ready',
          updatedAt: '2099-01-02T00:00:00.000Z',
        })
      ).record;
      assert.equal(a1WorkerAfterReattach.registrationSeq, a1Reattached.registrationSeq);

      // R8-P2-1: Worker status update and extraction bundle write from a superseded PDF generation
      // (a1's old registrationSeq) are rejected without clobbering a1Reattached.
      const staleWorkerRes = await contentStore.upsertContentAsset(
        {
          ...a1,
          checksum: 'stale_sha_should_not_overwrite',
          byteSize: 1,
          status: 'failed',
          metadata: { stale: true },
          updatedAt: '2099-01-03T00:00:00.000Z',
        },
        {
          expectedGeneration: {
            registrationSeq: a1.registrationSeq ?? null,
            checksum: a1.checksum,
          },
        },
      );
      assert.equal(staleWorkerRes.rejectedStaleGeneration, true);
      const a1AfterStaleWorker = await contentStore.findContentAssetById(a1Reattached.id);
      assert.equal(a1AfterStaleWorker?.checksum, a1Reattached.checksum);
      assert.equal(a1AfterStaleWorker?.byteSize, a1Reattached.byteSize);
      assert.equal(a1AfterStaleWorker?.status, 'ready');
      await assert.rejects(
        () =>
          contentStore.upsertFulltextExtractionBundle(
            {
              document: {
                id: `doc_stale_${suffix}`,
                literatureId: litId,
                sourceAssetId: a1.id,
                normalizedText: 'stale',
                normalizedTextPath: null,
                normalizedTextChecksum: 'stale_chk',
                parserName: 'grobid',
                parserVersion: '0.8',
                parserArtifactPath: null,
                parserArtifactMimeType: null,
                status: 'READY',
                diagnostics: [],
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              sections: [],
              paragraphs: [],
              anchors: [],
            },
            {
              expectedGeneration: {
                registrationSeq: a1.registrationSeq ?? null,
                checksum: a1.checksum,
              },
            },
          ),
        /STALE_CONTENT_ASSET_GENERATION/,
      );

      // R2-P1-1: Array-form batch prisma.$transaction([...]) succeeds when writer epoch matches
      const batchOkId = `tc_batch_ok_${suffix}`;
      const [batchCreated, batchCount] = await prisma.$transaction([
        prisma.titleCard.create({
          data: {
            id: batchOkId,
            workingTitle: 'Batch Tx Matching Epoch',
            brief: 'Verifies runtime 1 / COUNT(*) assertion does not constant-fold',
            status: 'active',
            basketUpdatedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        }),
        prisma.titleCard.count({ where: { id: batchOkId } }),
      ]);
      assert.equal(batchCreated.id, batchOkId);
      assert.equal(batchCount, 1);

      // P1-8 + R2-P1-1: Lease takeover fences BOTH standalone AND array-form batch Prisma mutations
      await leaseA.release();
      await leaseB.acquireOrFailFast();
      // Keep active lease pointed at stale leaseA to simulate an unfenced stale process trying a native write
      setActiveWriterLeaseManager(leaseA);
      await assert.rejects(
        () =>
          prisma.titleCard.create({
            data: {
              id: `tc_stale_${suffix}`,
              workingTitle: 'Should Be Fenced',
              brief: 'Should fail with 503',
              status: 'active',
              basketUpdatedAt: now,
              createdAt: now,
              updatedAt: now,
            },
          }),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
      );
      // Force stale epoch check on array-form batch transaction (simulate leaseA thinking it is healthy with stale epoch)
      (leaseA as unknown as { active: boolean }).active = true;
      await assert.rejects(
        () =>
          prisma.$transaction([
            prisma.titleCard.create({
              data: {
                id: `tc_batch_stale_${suffix}`,
                workingTitle: 'Should Rollback On Stale Batch Epoch',
                brief: 'Should trigger 22012 -> WORKSPACE_WRITER_LEASE_LOST',
                status: 'active',
                basketUpdatedAt: now,
                createdAt: now,
                updatedAt: now,
              },
            }),
          ]),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
      );
      // R5-P1-3: Stale epoch must also fence standalone $executeRawUnsafe & $executeRaw mutations in PostgreSQL!
      await assert.rejects(
        () =>
          prisma.$executeRawUnsafe(
            'UPDATE "TitleCard" SET "workingTitle" = $1 WHERE "id" = $2',
            'Stale Raw Unsafe Write Must Fail',
            titleCardId,
          ),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
      );
      await assert.rejects(
        () =>
          prisma.$executeRaw`UPDATE "TitleCard" SET "workingTitle" = ${'Stale Raw Tagged Write Must Fail'} WHERE "id" = ${titleCardId}`,
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST',
      );
      (leaseA as unknown as { active: boolean }).active = false;
      setActiveWriterLeaseManager(leaseB);
      const intactCard = await prisma.titleCard.findUnique({ where: { id: titleCardId } });
      assert.equal(intactCard?.workingTitle, 'Evidence Map Head Test');
      const leaked = await prisma.titleCard.findUnique({ where: { id: `tc_stale_${suffix}` } });
      assert.equal(leaked, null);
      const batchLeaked = await prisma.titleCard.findUnique({
        where: { id: `tc_batch_stale_${suffix}` },
      });
      assert.equal(batchLeaked, null);
    } finally {
      setActiveWriterLeaseManager(null);
      await prisma.literatureRecord.deleteMany({ where: { id: litId } }).catch(() => {});
      await prisma.topicSelectionResearchArenaSession.deleteMany({ where: { titleCardId } }).catch(() => {});
      await prisma.topicSelectionEvidenceMap.deleteMany({ where: { titleCardId } }).catch(() => {});
      await prisma.titleCard.deleteMany({ where: { id: { in: [titleCardId, `tc_batch_ok_${suffix}`] } } }).catch(() => {});
      await leaseA.release();
      await leaseB.release();
    }
  });

  it('Round-12 PostgreSQL guards: blocks workspace delete on unsettled commands, blocks ambiguous proposal claim, rejects retired evidence-map checkpoint replacement, and pages literature catalog in SQL', async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const lease = new PostgresWriterLeaseManager({
      connectionString: databaseUrl!,
      prisma,
      keepaliveIntervalMs: 0,
    });
    const wsId = `pw_r12_${suffix}`;
    const thId = `pwt_r12_${suffix}`;
    const runId = `pwor_r12_${suffix}`;
    const tcId = `tc_r12_pg_${suffix}`;
    const litIds = [
      `lit_r12_${suffix}_c`,
      `lit_r12_${suffix}_a`,
      `lit_r12_${suffix}_b`,
      `lit_r12_${suffix}_old`,
    ];
    try {
      await lease.acquireOrFailFast();
      setActiveWriterLeaseManager(lease);
      const nowIso = new Date().toISOString();
      const wsRepo = new PrismaPaperWorkspaceRepository(prisma, lease);
      createdWorkspaceIds.push(wsId);

      // 1. R12-P1-3 & R12-P2-2 on PostgreSQL
      await wsRepo.createWorkspace({
        id: wsId,
        display_title: `R12 PG Guards ${suffix}`,
        workspace_dir: `/tmp/pw-r12-pg-${suffix}`,
        lineage_kind: 'topic_card',
        shelf_status: 'active',
        default_provider: 'codex',
        default_autonomy_mode: 'confirm_each_step',
        now: nowIso,
      });
      await wsRepo.createThread({
        id: thId,
        workspace_id: wsId,
        title: 'Thread 1',
        provider: 'codex',
        autonomy_mode: 'confirm_each_step',
        now: nowIso,
      });
      await wsRepo.createOperatorRun({
        id: runId,
        workspace_id: wsId,
        thread_id: thId,
        provider: 'codex',
        origin_channel: 'desktop_privileged',
        run_status: 'completed',
        now: nowIso,
      });
      const cmdId = `pwcl_r12_pg_${suffix}`;
      await wsRepo.createCommandLedger({
        id: cmdId,
        operator_run_id: runId,
        workspace_id: wsId,
        thread_id: thId,
        action_scope: 'topic_selection.other',
        target_source_hash: `hash_other_${suffix}`,
        idempotency_key: `idem_other_${suffix}`,
        canonical_request: {},
        request_hash: `req_other_${suffix}`,
        claim_status: 'claimed',
        now: nowIso,
      });
      await assert.rejects(
        () => wsRepo.deleteWorkspace(wsId),
        (err: unknown) =>
          typeof err === 'object' && err !== null && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED',
      );

      await wsRepo.updateCommandLedger(cmdId, {
        expected_current_status: 'claimed',
        claim_status: 'ambiguous',
        now: nowIso,
      });
      const propId = `pwpp_r12_pg_${suffix}`;
      await wsRepo.createPendingProposal({
        id: propId,
        workspace_id: wsId,
        thread_id: thId,
        operator_run_id: runId,
        proposal_kind: 'domain_action_confirm',
        command_class: 'workflow_continuing',
        target_action_scope: 'topic_selection.advance_single_step',
        payload: {},
        source_hash: `hash_prop_${suffix}`,
        now: nowIso,
      });
      await assert.rejects(
        () => wsRepo.claimProposalAndCreateCommandLedger({
          proposal_id: propId,
          workspace_id: wsId,
          command: {
            id: `pwcl_r12_pg_claim_${suffix}`,
            operator_run_id: runId,
            workspace_id: wsId,
            thread_id: thId,
            action_scope: 'topic_selection.advance_single_step',
            target_source_hash: `hash_prop_${suffix}`,
            idempotency_key: `idem_prop_${suffix}`,
            canonical_request: {},
            request_hash: `req_prop_${suffix}`,
            claim_status: 'claimed',
            now: nowIso,
          },
          now: nowIso,
        }),
        (err: unknown) =>
          typeof err === 'object' && err !== null && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
      );
      assert.equal((await wsRepo.findPendingProposalById(propId))?.status, 'pending');

      // Reconciling the ambiguous command allows deletion to succeed cleanly
      await wsRepo.updateCommandLedger(cmdId, {
        expected_current_status: 'ambiguous',
        claim_status: 'failed_recoverable',
        now: nowIso,
      });
      await wsRepo.deleteWorkspace(wsId);
      assert.equal(await wsRepo.findWorkspaceById(wsId), null);

      // 2. R12-P2-1 on PostgreSQL: retired EvidenceMap cannot replace current map's checkpoint
      const now = new Date();
      await prisma.titleCard.create({
        data: {
          id: tcId,
          workingTitle: `R12 Checkpoint Race ${suffix}`,
          brief: 'Brief',
          status: 'active',
          basketUpdatedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });
      const evRepo = new PrismaTopicSelectionEvidenceMapRepository(prisma);
      const ckptRepo = new PrismaTopicSelectionResearchCheckpointRepository(prisma);
      const makePgMap = (id: string, ver: string) => ({
        evidence_map_id: id,
        workspace_id: null,
        title_card_id: tcId,
        evidence_map_version: ver,
        status: 'ready' as const,
        review_status: 'machine_checked' as const,
        freshness_status: 'current' as const,
        search_run_ref: { ref_type: 'search_run', ref_id: `sr_${suffix}`, title_card_id: tcId, version_id: 'v1' },
        search_plan_ref: { ref_type: 'search_plan', ref_id: `sp_${suffix}`, title_card_id: tcId, version_id: 'v1' },
        literature_snapshot_ref: { ref_type: 'literature_resource_pool_snapshot', ref_id: `snap_${suffix}`, title_card_id: tcId, version_id: 'v1' },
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
        created_at: nowIso,
      });
      const emA = `em_r12_pg_a_${suffix}`;
      const emB = `em_r12_pg_b_${suffix}`;
      await evRepo.createEvidenceMapWithRecords({ evidence_map: makePgMap(emA, 'v1'), evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
      await evRepo.createEvidenceMapWithRecords({ evidence_map: makePgMap(emB, 'v2'), evidence_units: [], typed_links: [], clusters: [], patterns: [], conflict_sets: [] });
      const hashB = crypto.createHash('sha256').update(emB).digest('hex');
      const hashA = crypto.createHash('sha256').update(emA).digest('hex');
      const ckptB = await ckptRepo.replaceCurrentCheckpoint({
        research_checkpoint_id: `rc_b_${suffix}`,
        checkpoint_key: `ck_b_${suffix}`,
        current_checkpoint_key: `${tcId}:evidence_landscape`,
        workspace_id: null,
        title_card_id: tcId,
        checkpoint_kind: 'evidence_landscape',
        contract_version: 'v1',
        provenance_class: 'native',
        policy_version_id: null,
        target_ref: { ref_type: 'evidence_map', ref_id: emB, title_card_id: tcId, version_id: 'v2' },
        target_snapshot_hash: hashB,
        packet_hash: hashB,
        input_snapshot_id: `in_rc_b_${suffix}`,
        source_refs: [],
        allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
        required_action_refs: [],
        decision_authority_ref: null,
        status: 'pending',
        supersedes_checkpoint_id: null,
        superseded_by_checkpoint_id: null,
        created_at: nowIso,
        updated_at: nowIso,
        decided_at: null,
        superseded_at: null,
      });
      await assert.rejects(
        () => ckptRepo.replaceCurrentCheckpoint({
          research_checkpoint_id: `rc_a_${suffix}`,
          checkpoint_key: `ck_a_${suffix}`,
          current_checkpoint_key: `${tcId}:evidence_landscape`,
          workspace_id: null,
          title_card_id: tcId,
          checkpoint_kind: 'evidence_landscape',
          contract_version: 'v1',
          provenance_class: 'native',
          policy_version_id: null,
          target_ref: { ref_type: 'evidence_map', ref_id: emA, title_card_id: tcId, version_id: 'v1' },
          target_snapshot_hash: hashA,
          packet_hash: hashA,
          input_snapshot_id: `in_rc_a_${suffix}`,
          source_refs: [],
          allowed_actions: ['advance', 'loopback', 'hold', 'reject'],
          required_action_refs: [],
          decision_authority_ref: null,
          status: 'pending',
          supersedes_checkpoint_id: null,
          superseded_by_checkpoint_id: null,
          created_at: nowIso,
          updated_at: nowIso,
          decided_at: null,
          superseded_at: null,
        }),
        (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
      );
      assert.equal((await ckptRepo.findCurrentCheckpoint(tcId, 'evidence_landscape'))?.research_checkpoint_id, ckptB.research_checkpoint_id);

      // 3. R12-P2-8 on PostgreSQL: DB-level catalog filtering, wildcard escaping, count, and id tie-breaker
      const litRepo = new PrismaLiteratureRepository(prisma);
      const sameTs = '2026-04-01T00:00:00.000Z';
      for (const [id, title, authors, updatedAt] of [
        [litIds[0]!, `R12_${suffix} 100% Sparse Attention C`, ['Mei Takahashi'], sameTs],
        [litIds[1]!, `R12_${suffix} 100% Sparse Attention A`, ['Kenji Sato'], sameTs],
        [litIds[2]!, `R12_${suffix} 100% Sparse Attention B`, ['Mei Takahashi'], sameTs],
        [litIds[3]!, `R12_${suffix} 100% Sparse Attention Old`, ['Mei Takahashi'], '2025-11-01T00:00:00.000Z'],
      ] as const) {
        await litRepo.createLiterature({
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
      const pgPage1 = await litRepo.listLiteraturesPage({ q: `R12_${suffix} 100%`, limit: 2, offset: 0 });
      const pgPage2 = await litRepo.listLiteraturesPage({ q: `R12_${suffix} 100%`, limit: 2, offset: 2 });
      assert.equal(pgPage1.totalCount, 4);
      assert.deepEqual(pgPage1.items.map((i) => i.id), [litIds[1], litIds[2]]);
      assert.deepEqual(pgPage2.items.map((i) => i.id), [litIds[0], litIds[3]]);
      const pgByAuthor = await litRepo.listLiteraturesPage({ q: 'Mei Takahashi', limit: 10, offset: 0 });
      assert.ok(pgByAuthor.items.some((i) => i.id === litIds[0]));
      assert.ok(!pgByAuthor.items.some((i) => i.id === litIds[1]));

      // 4. R13-P2-1 on PostgreSQL: locked upsertPipelineStageState rejects stale PDF SUCCEEDED commit
      const assetA = (await litRepo.upsertContentAsset({
        id: `ast_r13_pg_a_${suffix}`,
        literatureId: litIds[0]!,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: `/tmp/r13-pg-${suffix}/a.pdf`,
        checksum: 'sha_a',
        mimeType: 'application/pdf',
        byteSize: 10,
        rightsClass: 'OA',
        status: 'registered',
        metadata: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      }, { advanceRegistrationSeq: true })).record;
      await litRepo.upsertContentAsset({
        id: `ast_r13_pg_b_${suffix}`,
        literatureId: litIds[0]!,
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath: `/tmp/r13-pg-${suffix}/b.pdf`,
        checksum: 'sha_b',
        mimeType: 'application/pdf',
        byteSize: 12,
        rightsClass: 'OA',
        status: 'registered',
        metadata: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      }, { advanceRegistrationSeq: true });
      const fencedStage = await litRepo.upsertPipelineStageState(
        {
          id: `st_r13_pg_${suffix}`,
          literatureId: litIds[0]!,
          stageCode: 'FULLTEXT_PREPROCESSED',
          status: 'SUCCEEDED',
          lastRunId: null,
          detail: { source_asset_id: assetA.id },
          updatedAt: nowIso,
        },
        {
          expectedContentAssetGeneration: {
            assetId: assetA.id,
            registrationSeq: assetA.registrationSeq ?? null,
            checksum: assetA.checksum,
          },
        },
      );
      assert.equal(fencedStage.rejectedStaleGeneration, true);
      assert.equal(fencedStage.record.status, 'BLOCKED');
      assert.equal(fencedStage.record.detail.reason_code, 'FULLTEXT_SOURCE_SUPERSEDED');

      // 5. R18-P1-2 on PostgreSQL: createEmbeddingVersion rejects superseded PDF generation under advisory lock
      await assert.rejects(
        () =>
          litRepo.createEmbeddingVersion(
            {
              id: `ev_r18_stale_${suffix}`,
              literatureId: litIds[0]!,
              versionNo: 1,
              status: 'BUILDING',
              profileId: 'default',
              provider: 'openai',
              model: 'text-embedding-3-large',
              dimension: 3,
              chunkCount: 1,
              vectorCount: 1,
              tokenCount: 10,
              inputChecksum: 'chk_in',
              chunkArtifactChecksum: 'chk_c',
              embeddingArtifactChecksum: 'chk_e',
              indexArtifactChecksum: null,
              indexPublicationRevisionId: 'rev_r18_1',
              lineageJson: { source_asset_id: assetA.id },
              indexedAt: null,
              activatedAt: null,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
            {
              expectedContentAssetGeneration: {
                assetId: assetA.id,
                registrationSeq: assetA.registrationSeq ?? null,
                checksum: assetA.checksum,
              },
            },
          ),
        /STALE_CONTENT_ASSET_GENERATION/,
      );

      // 6. R18-P2-3 on PostgreSQL: atomic single-tx PaperWorkspace + TitleCard rename sync
      const pwRepo = new PrismaPaperWorkspaceRepository(prisma);
      const pwId = `pw_r18_sync_${suffix}`;
      const pwtId = `pwt_r18_sync_${suffix}`;
      await pwRepo.createWorkspaceWithInitialThread(
        {
          id: pwId,
          display_title: 'Before Atomic Sync',
          workspace_dir: `/tmp/r18-sync-${suffix}`,
          lineage_kind: 'topic_card',
          title_card_id: tcId,
          shelf_status: 'active',
          default_provider: 'codex',
          default_autonomy_mode: 'stop_at_human_gates',
          now: nowIso,
        },
        {
          id: pwtId,
          workspace_id: pwId,
          title: 'Main',
          provider: 'codex',
          autonomy_mode: 'stop_at_human_gates',
          now: nowIso,
        },
      );
      await pwRepo.updateWorkspace(pwId, {
        display_title: 'After Atomic Sync',
        sync_title_card: {
          title_card_id: tcId,
          working_title: 'After Atomic Sync',
        },
        now: nowIso,
      });
      const updatedWs = await pwRepo.findWorkspaceById(pwId);
      const updatedTc = await prisma.titleCard.findUnique({ where: { id: tcId } });
      assert.equal(updatedWs?.display_title, 'After Atomic Sync');
      assert.equal(updatedTc?.workingTitle, 'After Atomic Sync');
      await prisma.paperWorkspace.deleteMany({ where: { id: pwId } });

      // 7. R20-P1-2 on PostgreSQL: successor publication derived from retired emA MUST reject
      //    and leave current emB untouched.
      const emSuccId = `em_r20_succ_${suffix}`;
      const deltaRef = {
        ref_type: 'material_evidence_delta',
        ref_id: `delta_r20_${suffix}`,
        title_card_id: tcId,
        version_id: 'v1',
      };
      await assert.rejects(
        () =>
          evRepo.publishEvidenceMapSuccessorWithRecords({
            expected_predecessor_id: emA,
            expected_lineage_revision: 0,
            material_evidence_delta_ref: deltaRef,
            successor_records: {
              evidence_map: {
                ...makePgMap(emSuccId, 'v2-from-retired'),
                predecessor_evidence_map_ref: {
                  ref_type: 'evidence_map',
                  ref_id: emA,
                  title_card_id: tcId,
                  version_id: 'v1',
                },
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
      const emBAfterSuccAttempt = await evRepo.findEvidenceMapById(emB);
      assert.equal(emBAfterSuccAttempt?.status, 'ready');
      assert.equal(emBAfterSuccAttempt?.freshness_status, 'current');

      // 8. R20-P1-1 on PostgreSQL: concurrent createDecision(advance) waiting behind the
      //    per-titleCard advisory lock MUST read a fresh ReadCommitted post-lock snapshot and
      //    reject once the concurrent map retirement commits.
      let releaseRetireTx!: () => void;
      const retireHold = new Promise<void>((resolve) => {
        releaseRetireTx = resolve;
      });
      let lockHeldResolve!: () => void;
      const lockHeld = new Promise<void>((resolve) => {
        lockHeldResolve = resolve;
      });
      const retirePromise = prisma.$transaction(async (tx) => {
        await acquireCheckpointObjectionLock(tx, tcId);
        lockHeldResolve();
        await tx.topicSelectionEvidenceMap.update({
          where: { id: emB },
          data: {
            status: 'stale',
            freshnessStatus: 'stale',
            staleReasonCodes: ['REPLACED_BY_NEW_EVIDENCE_MAP'],
            retiredByEvidenceMapId: `em_r20_c_${suffix}`,
          },
        });
        await retireHold;
      });
      await lockHeld;
      const decisionPromise = ckptRepo.createDecision({
        checkpoint: {
          ...ckptB,
          status: 'decided',
          decided_at: nowIso,
          updated_at: nowIso,
        },
        decision: {
          research_checkpoint_decision_id: `rcd_r20_${suffix}`,
          decision_key: `dk_r20_${suffix}`,
          research_checkpoint_id: ckptB.research_checkpoint_id,
          human_confirmed_decision_id: `hcd_r20_${suffix}`,
          workspace_id: null,
          title_card_id: tcId,
          checkpoint_kind: 'evidence_landscape',
          decision_kind: 'evidence_landscape_confirmation',
          decision: 'advance',
          actor: { actor_type: 'human', actor_id: 'researcher_1' },
          confirmed_snapshot_hash: ckptB.target_snapshot_hash,
          rationale: 'Should fail after waiting behind retirement',
          review_payload: {
            review_kind: 'evidence_landscape',
            nearest_work_reviewed: true,
            disconfirming_evidence_reviewed: true,
            source_quality_reviewed: true,
            limitations: [],
          },
          required_action_refs: [],
          loopback_target: null,
          loopback_refs: [],
          created_at: nowIso,
        },
        human_confirmed_decision: {
          human_confirmed_decision_id: `hcd_r20_${suffix}`,
          workspace_id: null,
          title_card_id: tcId,
          target_ref: {
            ref_type: 'research_checkpoint',
            ref_id: ckptB.research_checkpoint_id,
            title_card_id: tcId,
          },
          decision_type: 'confirm',
          actor: { actor_type: 'human', actor_id: 'researcher_1' },
          rationale: 'Should fail after waiting behind retirement',
          artifact_refs: [],
          policy_version_id: null,
          resulting_authority_refs: [
            {
              ref_type: 'research_checkpoint_decision',
              ref_id: `rcd_r20_${suffix}`,
              title_card_id: tcId,
            },
          ],
          created_at: nowIso,
        },
      });
      // Give createDecision time to enter its transaction and block on pg_advisory_xact_lock
      await new Promise((resolve) => setTimeout(resolve, 120));
      releaseRetireTx();
      await retirePromise;
      await assert.rejects(
        () => decisionPromise,
        (err: unknown) => err instanceof TopicSelectionResearchCheckpointCurrentConflictError,
        'Waiting advance decision MUST see retired EvidenceMap in fresh post-lock snapshot and reject',
      );
    } finally {
      setActiveWriterLeaseManager(null);
      await prisma.paperWorkspace.deleteMany({ where: { id: `pw_r18_sync_${suffix}` } }).catch(() => {});
      await prisma.literatureRecord.deleteMany({ where: { id: { in: litIds } } }).catch(() => {});
      await prisma.topicSelectionResearchCheckpointDecision.deleteMany({ where: { titleCardId: tcId } }).catch(() => {});
      await prisma.topicSelectionHumanConfirmedDecision.deleteMany({ where: { titleCardId: tcId } }).catch(() => {});
      await prisma.topicSelectionResearchCheckpoint.deleteMany({ where: { titleCardId: tcId } }).catch(() => {});
      await prisma.topicSelectionEvidenceMap.deleteMany({ where: { titleCardId: tcId } }).catch(() => {});
      await prisma.titleCard.deleteMany({ where: { id: tcId } }).catch(() => {});
      await lease.release();
    }
  });
});
