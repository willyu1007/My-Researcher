-- T-158 Phase 3: Paper Workspace schema, single-writer epoch lease, and domain lineage/freshness columns.

-- 1. LiteratureAbstractProfile: add inputFingerprint & contentChangedAt (keep NULL on existing rows)
ALTER TABLE "LiteratureAbstractProfile"
  ADD COLUMN "inputFingerprint" TEXT,
  ADD COLUMN "contentChangedAt" TIMESTAMPTZ(6);

UPDATE "LiteraturePipelineStageState" s
SET
  "status" = 'STALE',
  "detail" = jsonb_set(
    COALESCE(s."detail", '{}'::jsonb),
    '{reason_code}',
    '"LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED"'::jsonb,
    true
  ),
  "updatedAt" = NOW()
WHERE s."stageCode" = 'ABSTRACT_READY'
  AND s."status" = 'SUCCEEDED'
  AND NOT EXISTS (
    SELECT 1
    FROM "LiteratureAbstractProfile" p
    WHERE p."literatureId" = s."literatureId"
      AND p."inputFingerprint" IS NOT NULL
  );

UPDATE "LiteraturePipelineState" st
SET
  "abstractReady" = false,
  "updatedAt" = NOW()
WHERE st."abstractReady" = true
  AND NOT EXISTS (
    SELECT 1
    FROM "LiteratureAbstractProfile" p
    WHERE p."literatureId" = st."literatureId"
      AND p."inputFingerprint" IS NOT NULL
  );

-- 2. LiteratureContentAsset: add global monotonic nullable registrationSeq + sequence & safe single-asset backfill
ALTER TABLE "LiteratureContentAsset"
  ADD COLUMN "registrationSeq" BIGINT;

CREATE UNIQUE INDEX "lca_registration_seq_key"
  ON "LiteratureContentAsset"("registrationSeq");

CREATE SEQUENCE IF NOT EXISTS "LiteratureContentAsset_registrationSeq_seq"
  AS BIGINT
  START WITH 1
  INCREMENT BY 1;

WITH single_raw AS (
  SELECT "literatureId"
  FROM "LiteratureContentAsset"
  WHERE "assetKind" = 'raw_fulltext'
  GROUP BY "literatureId"
  HAVING COUNT(*) = 1
),
ordered_assets AS (
  SELECT
    a."id",
    ROW_NUMBER() OVER (ORDER BY a."createdAt" ASC, a."id" ASC) AS seq_no
  FROM "LiteratureContentAsset" a
  INNER JOIN single_raw s ON s."literatureId" = a."literatureId"
  WHERE a."assetKind" = 'raw_fulltext'
)
UPDATE "LiteratureContentAsset" a
SET "registrationSeq" = o.seq_no
FROM ordered_assets o
WHERE a."id" = o."id";

SELECT setval(
  '"LiteratureContentAsset_registrationSeq_seq"',
  GREATEST(COALESCE((SELECT MAX("registrationSeq") FROM "LiteratureContentAsset"), 0), 1),
  (SELECT MAX("registrationSeq") FROM "LiteratureContentAsset") IS NOT NULL
);

-- Multi-asset raw_fulltext literatures stay registrationSeq = NULL and mark derived stages STALE (order unverified)
UPDATE "LiteraturePipelineStageState" s
SET
  "status" = 'STALE',
  "detail" = jsonb_set(
    COALESCE(s."detail", '{}'::jsonb),
    '{reason_code}',
    '"LEGACY_SOURCE_ORDER_UNVERIFIED"'::jsonb,
    true
  ),
  "updatedAt" = NOW()
WHERE s."stageCode" IN ('FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED')
  AND s."status" = 'SUCCEEDED'
  AND EXISTS (
    SELECT 1
    FROM "LiteratureContentAsset" a
    WHERE a."literatureId" = s."literatureId"
      AND a."assetKind" = 'raw_fulltext'
    GROUP BY a."literatureId"
    HAVING COUNT(*) > 1
  );

-- Remaining legacy SUCCEEDED derived stages lack immutable upstream lineage proof -> STALE
UPDATE "LiteraturePipelineStageState" s
SET
  "status" = 'STALE',
  "detail" = jsonb_set(
    COALESCE(s."detail", '{}'::jsonb),
    '{reason_code}',
    '"LEGACY_LINEAGE_UNVERIFIED"'::jsonb,
    true
  ),
  "updatedAt" = NOW()
WHERE s."stageCode" IN ('FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED')
  AND s."status" = 'SUCCEEDED';

-- R18-P1-1: Preserve keyContentReady for literature that already has a usable active index so
-- resolveRetrievalReadiness keeps it retrievable with a LEGACY_LINEAGE_UNVERIFIED stale warning
-- instead of dropping it with KEY_CONTENT_NOT_READY.
UPDATE "LiteraturePipelineState" st
SET
  "keyContentReady" = false,
  "updatedAt" = NOW()
WHERE st."keyContentReady" = true
  AND NOT EXISTS (
    SELECT 1
    FROM "LiteratureRecord" l
    INNER JOIN "LiteratureEmbeddingVersion" ev
      ON ev."id" = l."activeEmbeddingVersionId"
    WHERE l."id" = st."literatureId"
      AND (ev."status" = 'ACTIVE' OR ev."activatedAt" IS NOT NULL)
  )
  AND EXISTS (
    SELECT 1
    FROM "LiteraturePipelineStageState" s
    WHERE s."literatureId" = st."literatureId"
      AND s."stageCode" = 'KEY_CONTENT_READY'
      AND s."status" = 'STALE'
  );

-- 3. LiteratureEmbeddingVersion: immutable activation publication revision & lineage snapshot
ALTER TABLE "LiteratureEmbeddingVersion"
  ADD COLUMN "indexPublicationRevisionId" TEXT,
  ADD COLUMN "lineageJson" JSONB;

-- 4. TopicSelectionResearchArenaSession: retiredByEvidenceMapId & upgraded tsras_current_chk
ALTER TABLE "TopicSelectionResearchArenaSession"
  ADD COLUMN "retiredByEvidenceMapId" TEXT;

CREATE INDEX "tsras_retired_by_map_idx"
  ON "TopicSelectionResearchArenaSession"("retiredByEvidenceMapId");

ALTER TABLE "TopicSelectionResearchArenaSession"
  DROP CONSTRAINT "tsras_current_chk",
  ADD CONSTRAINT "tsras_current_chk" CHECK (
    ("status" = 'superseded' AND "currentArenaKey" IS NULL AND "supersededAt" IS NOT NULL
      AND (("supersededByArenaSessionId" IS NOT NULL AND "retiredByEvidenceMapId" IS NULL)
        OR ("supersededByArenaSessionId" IS NULL AND "retiredByEvidenceMapId" IS NOT NULL)))
    OR ("status" IN ('open', 'executing') AND "currentArenaKey" IS NOT NULL
      AND "supersededByArenaSessionId" IS NULL AND "supersededAt" IS NULL AND "retiredByEvidenceMapId" IS NULL)
    OR ("status" IN ('blocked', 'synthesized')
      AND "supersededByArenaSessionId" IS NULL AND "supersededAt" IS NULL
      AND (("currentArenaKey" IS NOT NULL AND "retiredByEvidenceMapId" IS NULL)
        OR ("currentArenaKey" IS NULL AND "retiredByEvidenceMapId" IS NOT NULL)))
  );

-- 5. TopicSelectionEvidenceMap: retiredByEvidenceMapId, duplicate current-head reconciliation, and partial unique head index
ALTER TABLE "TopicSelectionEvidenceMap"
  ADD COLUMN "retiredByEvidenceMapId" TEXT;

CREATE INDEX "tsem_retired_by_map_idx"
  ON "TopicSelectionEvidenceMap"("retiredByEvidenceMapId");

WITH duplicate_titles AS (
  SELECT "titleCardId"
  FROM "TopicSelectionEvidenceMap"
  WHERE "status" = 'ready' AND "freshnessStatus" = 'current'
  GROUP BY "titleCardId"
  HAVING COUNT(*) > 1
),
ranked_heads AS (
  SELECT
    m."id",
    m."titleCardId",
    ROW_NUMBER() OVER (
      PARTITION BY m."titleCardId"
      ORDER BY
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM "TopicSelectionResearchCheckpoint" c
            WHERE c."currentCheckpointKey" = m."titleCardId" || ':evidence_landscape'
              AND c."targetRefId" = m."id"
          ) THEN 0
          ELSE 1
        END ASC,
        m."createdAt" DESC,
        m."id" DESC
    ) AS rn
  FROM "TopicSelectionEvidenceMap" m
  INNER JOIN duplicate_titles d ON d."titleCardId" = m."titleCardId"
  WHERE m."status" = 'ready' AND m."freshnessStatus" = 'current'
),
winners AS (
  SELECT "titleCardId", "id" AS winner_id
  FROM ranked_heads
  WHERE rn = 1
),
losers AS (
  SELECT r."id" AS loser_id, r."titleCardId", w.winner_id
  FROM ranked_heads r
  INNER JOIN winners w ON w."titleCardId" = r."titleCardId"
  WHERE r.rn > 1
),
retire_maps AS (
  UPDATE "TopicSelectionEvidenceMap" m
  SET
    "status" = 'stale',
    "freshnessStatus" = 'stale',
    "retiredByEvidenceMapId" = l.winner_id,
    "staleReasonCodes" = CASE
      WHEN 'REPLACED_BY_NEW_EVIDENCE_MAP' = ANY(m."staleReasonCodes") THEN m."staleReasonCodes"
      ELSE array_append(m."staleReasonCodes", 'REPLACED_BY_NEW_EVIDENCE_MAP')
    END
  FROM losers l
  WHERE m."id" = l.loser_id
  RETURNING m."id"
),
retire_strength AS (
  UPDATE "TopicSelectionEvidenceStrengthAssessment" a
  SET
    "freshnessStatus" = 'stale',
    "staleReasonCodes" = CASE
      WHEN 'REPLACED_BY_NEW_EVIDENCE_MAP' = ANY(a."staleReasonCodes") THEN a."staleReasonCodes"
      ELSE array_append(a."staleReasonCodes", 'REPLACED_BY_NEW_EVIDENCE_MAP')
    END
  FROM losers l
  WHERE a."evidenceMapId" = l.loser_id
    AND a."freshnessStatus" = 'current'
  RETURNING a."id"
),
retire_open_arenas AS (
  UPDATE "TopicSelectionResearchArenaSession" s
  SET
    "status" = 'superseded',
    "terminationReason" = NULL,
    "supersededByArenaSessionId" = NULL,
    "supersededAt" = NOW(),
    "currentArenaKey" = NULL,
    "retiredByEvidenceMapId" = l.winner_id,
    "updatedAt" = NOW()
  FROM losers l
  WHERE s."currentArenaKey" = l."titleCardId" || ':evidence_landscape'
    AND s."targetRefId" = l.loser_id
    AND s."status" IN ('open', 'executing')
  RETURNING s."id"
)
UPDATE "TopicSelectionResearchArenaSession" s
SET
  "currentArenaKey" = NULL,
  "retiredByEvidenceMapId" = l.winner_id,
  "updatedAt" = NOW()
FROM losers l
WHERE s."currentArenaKey" = l."titleCardId" || ':evidence_landscape'
  AND s."targetRefId" = l.loser_id
  AND s."status" IN ('blocked', 'synthesized');

CREATE UNIQUE INDEX "tsem_title_card_current_head_uq"
  ON "TopicSelectionEvidenceMap"("titleCardId")
  WHERE "status" = 'ready' AND "freshnessStatus" = 'current';

-- 6. TopicSelectionPromotionGateCheck: monotonic publicationSeq per titleCardId
ALTER TABLE "TopicSelectionPromotionGateCheck"
  ADD COLUMN "publicationSeq" INTEGER;

WITH numbered_gates AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "titleCardId"
      ORDER BY "createdAt" ASC, "id" ASC
    )::INTEGER AS seq_no
  FROM "TopicSelectionPromotionGateCheck"
)
UPDATE "TopicSelectionPromotionGateCheck" g
SET "publicationSeq" = n.seq_no
FROM numbered_gates n
WHERE g."id" = n."id";

ALTER TABLE "TopicSelectionPromotionGateCheck"
  ALTER COLUMN "publicationSeq" SET NOT NULL;

CREATE UNIQUE INDEX "tspgc_title_pub_seq_key"
  ON "TopicSelectionPromotionGateCheck"("titleCardId", "publicationSeq");

CREATE INDEX "tspgc_title_pub_seq_desc_idx"
  ON "TopicSelectionPromotionGateCheck"("titleCardId", "publicationSeq" DESC);

-- 7. New PaperWorkspace* tables (9 models)
CREATE TABLE "PaperWorkspace" (
  "id" TEXT NOT NULL,
  "displayTitle" TEXT NOT NULL,
  "workspaceDir" TEXT NOT NULL,
  "shelfStatus" TEXT NOT NULL DEFAULT 'active',
  "lineageKind" TEXT NOT NULL,
  "titleCardId" TEXT,
  "literatureTopicId" TEXT,
  "acceptedBridgeId" TEXT,
  "paperProjectId" TEXT,
  "implementationProjectId" TEXT,
  "adoptedWaitingWorkflowRunId" TEXT,
  "defaultProvider" TEXT NOT NULL DEFAULT 'codex',
  "defaultAutonomyMode" TEXT NOT NULL DEFAULT 'stop_at_human_gates',
  "lastActiveThreadId" TEXT,
  "archivedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pw_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pw_workspace_dir_key" ON "PaperWorkspace"("workspaceDir");
CREATE UNIQUE INDEX "pw_accepted_bridge_key" ON "PaperWorkspace"("acceptedBridgeId");
CREATE UNIQUE INDEX "pw_paper_project_key" ON "PaperWorkspace"("paperProjectId");
CREATE UNIQUE INDEX "pw_impl_project_key" ON "PaperWorkspace"("implementationProjectId");
CREATE INDEX "pw_title_card_idx" ON "PaperWorkspace"("titleCardId");
CREATE INDEX "pw_lit_topic_idx" ON "PaperWorkspace"("literatureTopicId");
CREATE INDEX "pw_shelf_updated_idx" ON "PaperWorkspace"("shelfStatus", "updatedAt" DESC);
CREATE INDEX "pw_archived_at_idx" ON "PaperWorkspace"("archivedAt");
CREATE UNIQUE INDEX "pw_topic_card_uq"
  ON "PaperWorkspace"("titleCardId")
  WHERE "lineageKind" = 'topic_card' AND "titleCardId" IS NOT NULL;

CREATE TABLE "PaperWorkspaceThread" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'codex',
  "providerThreadId" TEXT,
  "autonomyMode" TEXT NOT NULL DEFAULT 'stop_at_human_gates',
  "threadStatus" TEXT NOT NULL DEFAULT 'idle',
  "activeOperatorRunId" TEXT,
  "materializedSnapshotSeq" INTEGER NOT NULL DEFAULT 0,
  "lastEventSeq" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(6) NOT NULL,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwt_workspace_fkey" FOREIGN KEY ("workspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pwt_workspace_updated_idx" ON "PaperWorkspaceThread"("workspaceId", "updatedAt" DESC);
CREATE INDEX "pwt_status_idx" ON "PaperWorkspaceThread"("threadStatus");

CREATE TABLE "PaperWorkspaceOperatorRun" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "originChannel" TEXT NOT NULL DEFAULT 'desktop_privileged',
  "provider" TEXT NOT NULL,
  "providerThreadId" TEXT,
  "providerTurnId" TEXT,
  "titleCardId" TEXT,
  "acceptedBridgeId" TEXT,
  "paperProjectId" TEXT,
  "implementationProjectId" TEXT,
  "originatingWorkflowRunId" TEXT,
  "lastCompletedNode" TEXT,
  "pendingProposalId" TEXT,
  "selectedArtifactRefsJson" JSONB NOT NULL DEFAULT '[]',
  "runStatus" TEXT NOT NULL,
  "partialAssistantText" TEXT NOT NULL DEFAULT '',
  "orchestratorTraceJson" JSONB NOT NULL DEFAULT '[]',
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMPTZ(6) NOT NULL,
  "endedAt" TIMESTAMPTZ(6),
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwor_workspace_fkey" FOREIGN KEY ("workspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwor_thread_fkey" FOREIGN KEY ("threadId") REFERENCES "PaperWorkspaceThread"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pwor_workspace_started_idx" ON "PaperWorkspaceOperatorRun"("workspaceId", "startedAt" DESC);
CREATE INDEX "pwor_thread_started_idx" ON "PaperWorkspaceOperatorRun"("threadId", "startedAt" DESC);
CREATE INDEX "pwor_status_idx" ON "PaperWorkspaceOperatorRun"("runStatus");
CREATE INDEX "pwor_workflow_run_idx" ON "PaperWorkspaceOperatorRun"("originatingWorkflowRunId");

CREATE TABLE "PaperWorkspaceCommandLedger" (
  "id" TEXT NOT NULL,
  "operatorRunId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "actionScope" TEXT NOT NULL,
  "targetSourceHash" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "canonicalRequestJson" JSONB NOT NULL,
  "requestHash" TEXT NOT NULL,
  "receiptRefJson" JSONB,
  "claimStatus" TEXT NOT NULL,
  "supersededByCommandId" TEXT,
  "humanDispositionJson" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwcl_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwcl_operator_run_fkey" FOREIGN KEY ("operatorRunId") REFERENCES "PaperWorkspaceOperatorRun"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwcl_workspace_fkey" FOREIGN KEY ("workspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwcl_thread_fkey" FOREIGN KEY ("threadId") REFERENCES "PaperWorkspaceThread"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "pwcl_workspace_idemp_key" ON "PaperWorkspaceCommandLedger"("workspaceId", "idempotencyKey");
CREATE INDEX "pwcl_operator_run_idx" ON "PaperWorkspaceCommandLedger"("operatorRunId");
CREATE INDEX "pwcl_workspace_status_idx" ON "PaperWorkspaceCommandLedger"("workspaceId", "claimStatus");
CREATE INDEX "pwcl_thread_created_idx" ON "PaperWorkspaceCommandLedger"("threadId", "createdAt" DESC);
CREATE UNIQUE INDEX "pwcl_active_mutex_uq"
  ON "PaperWorkspaceCommandLedger"("workspaceId", "actionScope", "targetSourceHash")
  WHERE "claimStatus" IN ('claimed', 'ambiguous');

CREATE TABLE "PaperWorkspaceWriterLease" (
  "id" TEXT NOT NULL DEFAULT 'singleton',
  "writerEpoch" BIGINT NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwwl_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaperWorkspacePendingProposal" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "operatorRunId" TEXT NOT NULL,
  "proposalKind" TEXT NOT NULL,
  "commandClass" TEXT NOT NULL,
  "implementationProjectId" TEXT,
  "validationCycleId" TEXT,
  "targetActionScope" TEXT NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "previewHash" TEXT,
  "sourceHash" TEXT NOT NULL,
  "templateHash" TEXT,
  "reservedConfirmationRecordId" TEXT,
  "acceptanceBusinessIdempotencyKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "consumedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwpp_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwpp_workspace_fkey" FOREIGN KEY ("workspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwpp_thread_fkey" FOREIGN KEY ("threadId") REFERENCES "PaperWorkspaceThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwpp_operator_run_fkey" FOREIGN KEY ("operatorRunId") REFERENCES "PaperWorkspaceOperatorRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pwpp_workspace_status_idx" ON "PaperWorkspacePendingProposal"("workspaceId", "status");
CREATE INDEX "pwpp_thread_created_idx" ON "PaperWorkspacePendingProposal"("threadId", "createdAt" DESC);
CREATE INDEX "pwpp_operator_run_idx" ON "PaperWorkspacePendingProposal"("operatorRunId");

CREATE TABLE "PaperWorkspaceMessage" (
  "id" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "operatorRunId" TEXT,
  "role" TEXT NOT NULL,
  "contentMarkdown" TEXT NOT NULL,
  "orchestratorTraceJson" JSONB,
  "boundActionRefJson" JSONB,
  "materialRefsJson" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwm_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwm_thread_fkey" FOREIGN KEY ("threadId") REFERENCES "PaperWorkspaceThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwm_operator_run_fkey" FOREIGN KEY ("operatorRunId") REFERENCES "PaperWorkspaceOperatorRun"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "pwm_thread_created_idx" ON "PaperWorkspaceMessage"("threadId", "createdAt" ASC);
CREATE INDEX "pwm_operator_run_idx" ON "PaperWorkspaceMessage"("operatorRunId");

CREATE TABLE "PaperWorkspaceThreadEvent" (
  "threadId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "operatorRunId" TEXT,
  "eventType" TEXT NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwte_pkey" PRIMARY KEY ("threadId", "seq"),
  CONSTRAINT "pwte_thread_fkey" FOREIGN KEY ("threadId") REFERENCES "PaperWorkspaceThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwte_operator_run_fkey" FOREIGN KEY ("operatorRunId") REFERENCES "PaperWorkspaceOperatorRun"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "pwte_operator_run_idx" ON "PaperWorkspaceThreadEvent"("operatorRunId");

CREATE TABLE "PaperWorkspaceFileDiffSnapshot" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "operatorRunId" TEXT,
  "relPath" TEXT NOT NULL,
  "beforeSha256" TEXT,
  "afterSha256" TEXT NOT NULL,
  "unifiedDiffText" TEXT NOT NULL,
  "capturedAt" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pwfds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pwfds_workspace_fkey" FOREIGN KEY ("workspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "pwfds_operator_run_fkey" FOREIGN KEY ("operatorRunId") REFERENCES "PaperWorkspaceOperatorRun"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "pwfds_workspace_captured_idx" ON "PaperWorkspaceFileDiffSnapshot"("workspaceId", "capturedAt" DESC);
CREATE INDEX "pwfds_ws_path_captured_idx" ON "PaperWorkspaceFileDiffSnapshot"("workspaceId", "relPath", "capturedAt" DESC);
CREATE INDEX "pwfds_operator_run_idx" ON "PaperWorkspaceFileDiffSnapshot"("operatorRunId");
