-- Additive ValidationCycle supersession lineage and non-destructive WorkOrder branch retirement (T-159 Phase 2 / PI-GAP-05).
-- All columns are nullable and backward-compatible with historical cycles and branches (P507, P513).

ALTER TABLE "PaperImplementationValidationCycle"
  ADD COLUMN "supersedesCycleId" TEXT;

CREATE UNIQUE INDEX "pi_vc_supersedes_cycle_key"
  ON "PaperImplementationValidationCycle"("supersedesCycleId");

CREATE INDEX "pi_vc_project_supersedes_idx"
  ON "PaperImplementationValidationCycle"("implementationProjectId", "supersedesCycleId");

ALTER TABLE "PaperImplementationValidationCycle"
  ADD CONSTRAINT "pi_vc_supersedes_cycle_fkey"
  FOREIGN KEY ("supersedesCycleId")
  REFERENCES "PaperImplementationValidationCycle"("id")
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE "PaperImplementationExperimentWorkOrderBranchV2"
  ADD COLUMN "retiredAt" TIMESTAMPTZ(6),
  ADD COLUMN "retiredReason" TEXT,
  ADD COLUMN "retiredByActorType" TEXT,
  ADD COLUMN "retiredByActorId" TEXT,
  ADD COLUMN "retirementConfirmationId" TEXT;

CREATE INDEX "pi_ewo_branch_cycle_retired_idx"
  ON "PaperImplementationExperimentWorkOrderBranchV2"("validationCycleId", "retiredAt");
