-- CreateTable
CREATE TABLE "PaperWritingProject" (
    "projectId" TEXT NOT NULL,
    "paperWorkspaceId" TEXT,
    "title" TEXT NOT NULL,
    "sourceMode" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "venueProfileJson" JSONB NOT NULL,
    "workspaceRoot" TEXT NOT NULL,
    "manuscriptEntryTex" TEXT NOT NULL,
    "proofNoteTex" TEXT,
    "supplementRoot" TEXT,
    "claimEvidenceLedgerJson" JSONB NOT NULL DEFAULT '[]',
    "forbiddenIdentityTerms" JSONB NOT NULL DEFAULT '[]',
    "reproCommand" TEXT,
    "reproTimeoutMs" INTEGER NOT NULL DEFAULT 120000,
    "maxRounds" INTEGER NOT NULL DEFAULT 4,
    "contextJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwp_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "PaperWritingKnowledgeBundle" (
    "projectId" TEXT NOT NULL,
    "sourceMode" TEXT NOT NULL,
    "bundleHash" TEXT NOT NULL,
    "claimCeiling" TEXT,
    "compiledBibtex" TEXT NOT NULL DEFAULT '',
    "bundleJson" JSONB NOT NULL,
    "compiledAt" TIMESTAMPTZ(6) NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwkb_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "PaperWritingReviewRound" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "roundIndex" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "openP0P1Count" INTEGER NOT NULL DEFAULT 0,
    "allGatesPassed" BOOLEAN NOT NULL DEFAULT false,
    "deltaBaseHash" TEXT NOT NULL,
    "loopTranscriptHash" TEXT NOT NULL,
    "ledgerSnapshotJson" JSONB,
    "roundRecordJson" JSONB NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL,
    "completedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwrr_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperWritingTraceArtifact" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "roundIndex" INTEGER NOT NULL,
    "artifactName" TEXT NOT NULL,
    "runnerFamily" TEXT,
    "status" TEXT,
    "payloadJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperWritingEscalation" (
    "projectId" TEXT NOT NULL,
    "escalatedAtRound" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "packetJson" JSONB NOT NULL,
    "escalatedAt" TIMESTAMPTZ(6) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(6),
    "resolutionAction" TEXT,
    "resolutionNote" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwe_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE INDEX "pwp_workspace_idx" ON "PaperWritingProject"("paperWorkspaceId");

-- CreateIndex
CREATE INDEX "pwp_venue_updated_idx" ON "PaperWritingProject"("venueId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "pwkb_bundle_hash_idx" ON "PaperWritingKnowledgeBundle"("bundleHash");

-- CreateIndex
CREATE INDEX "pwrr_project_completed_idx" ON "PaperWritingReviewRound"("projectId", "completedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "pwrr_project_round_key" ON "PaperWritingReviewRound"("projectId", "roundIndex");

-- CreateIndex
CREATE INDEX "pwta_project_round_idx" ON "PaperWritingTraceArtifact"("projectId", "roundIndex");

-- CreateIndex
CREATE UNIQUE INDEX "pwta_project_round_name_key" ON "PaperWritingTraceArtifact"("projectId", "roundIndex", "artifactName");

-- CreateIndex
CREATE INDEX "pwe_resolved_at_idx" ON "PaperWritingEscalation"("resolvedAt");

-- AddForeignKey
ALTER TABLE "PaperWritingProject" ADD CONSTRAINT "pwp_workspace_fkey" FOREIGN KEY ("paperWorkspaceId") REFERENCES "PaperWorkspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperWritingKnowledgeBundle" ADD CONSTRAINT "pwkb_project_fkey" FOREIGN KEY ("projectId") REFERENCES "PaperWritingProject"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperWritingReviewRound" ADD CONSTRAINT "pwrr_project_fkey" FOREIGN KEY ("projectId") REFERENCES "PaperWritingProject"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperWritingTraceArtifact" ADD CONSTRAINT "pwta_project_fkey" FOREIGN KEY ("projectId") REFERENCES "PaperWritingProject"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperWritingEscalation" ADD CONSTRAINT "pwe_project_fkey" FOREIGN KEY ("projectId") REFERENCES "PaperWritingProject"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

