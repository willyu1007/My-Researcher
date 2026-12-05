-- DropIndex
DROP INDEX "pi_audit_cp_prep_idx";

-- DropIndex
DROP INDEX "pi_audit_cp_project_kind_idx";

-- DropIndex
DROP INDEX "pi_audit_cp_writing_idx";

-- AlterTable
ALTER TABLE "PaperImplementationAuditCheckpointRecord" ADD COLUMN     "appendSequence" SERIAL NOT NULL,
ADD COLUMN     "resolvedMaterialsHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "pi_audit_cp_append_seq_key" ON "PaperImplementationAuditCheckpointRecord"("appendSequence");

-- CreateIndex
CREATE INDEX "pi_audit_cp_project_kind_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "checkpointKind", "appendSequence" DESC);

-- CreateIndex
CREATE INDEX "pi_audit_cp_prep_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "preparationId", "appendSequence" DESC);

-- CreateIndex
CREATE INDEX "pi_audit_cp_writing_idx" ON "PaperImplementationAuditCheckpointRecord"("implementationProjectId", "writingEntryPacketId", "appendSequence" DESC);
