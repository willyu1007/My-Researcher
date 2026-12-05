-- CreateTable
CREATE TABLE "PaperImplementationAuditCheckpointRecord" (
    "id" TEXT NOT NULL,
    "appendSequence" SERIAL NOT NULL,
    "implementationProjectId" TEXT NOT NULL,
    "checkpointKind" TEXT NOT NULL,
    "validationCycleId" TEXT,
    "preparationId" TEXT,
    "preparationPreviewHash" TEXT,
    "preparationSourceHash" TEXT,
    "resolvedMaterialsHash" TEXT,
    "writingEntryPacketId" TEXT,
    "writingDeliveryHash" TEXT,
    "primarySubjectDigest" TEXT NOT NULL,
    "businessIdempotencyKey" TEXT NOT NULL,
    "auditorActorType" TEXT NOT NULL,
    "auditorActorId" TEXT,
    "auditorProfile" TEXT,
    "subjectArtifacts" JSONB NOT NULL DEFAULT '[]',
    "checks" JSONB NOT NULL DEFAULT '[]',
    "machineVerdict" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "recordContentHash" TEXT NOT NULL,
    "confirmationRecordId" TEXT,
    "signedOffAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pi_audit_cp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pi_audit_cp_append_seq_key" ON "PaperImplementationAuditCheckpointRecord"("appendSequence");

-- CreateIndex
CREATE UNIQUE INDEX "pi_audit_cp_confirmation_unique" ON "PaperImplementationAuditCheckpointRecord"("confirmationRecordId");

-- CreateIndex
CREATE INDEX "pi_audit_cp_project_kind_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "checkpointKind", "appendSequence" DESC);

-- CreateIndex
CREATE INDEX "pi_audit_cp_prep_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "preparationId", "appendSequence" DESC);

-- CreateIndex
CREATE INDEX "pi_audit_cp_writing_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "writingEntryPacketId", "appendSequence" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "pi_audit_cp_project_bkey_key" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "businessIdempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "piwep_owner_exact_unique" ON "PaperImplementationWritingEntryPacket"("id", "implementationProjectId");

-- AddForeignKey
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD CONSTRAINT "pi_audit_cp_project_fkey" FOREIGN KEY ("implementationProjectId") REFERENCES "PaperImplementationProject"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD CONSTRAINT "pi_audit_cp_cycle_fkey" FOREIGN KEY ("validationCycleId", "implementationProjectId") REFERENCES "PaperImplementationValidationCycle"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD CONSTRAINT "pi_audit_cp_prep_fkey" FOREIGN KEY ("preparationId", "implementationProjectId", "validationCycleId") REFERENCES "PaperImplementationExperimentPreparationReceipt"("id", "implementationProjectId", "validationCycleId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD CONSTRAINT "pi_audit_cp_writing_fkey" FOREIGN KEY ("writingEntryPacketId", "implementationProjectId") REFERENCES "PaperImplementationWritingEntryPacket"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD CONSTRAINT "pi_audit_cp_confirmation_fkey" FOREIGN KEY ("confirmationRecordId", "implementationProjectId") REFERENCES "PaperImplementationHumanConfirmationRecord"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

