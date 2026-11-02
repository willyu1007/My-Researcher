-- CreateTable
CREATE TABLE "PaperImplementationExperimentPreparationReceipt" (
    "id" TEXT NOT NULL,
    "implementationProjectId" TEXT NOT NULL,
    "validationCycleId" TEXT NOT NULL,
    "branchKey" TEXT NOT NULL,
    "businessIdempotencyKey" TEXT NOT NULL,
    "commandHash" TEXT NOT NULL,
    "confirmationRecordId" TEXT NOT NULL,
    "previewJson" JSONB NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "completedBranchId" TEXT,
    "completedRevisionId" TEXT,
    "leaseOwner" TEXT,
    "leaseVersion" INTEGER NOT NULL DEFAULT 0,
    "leaseExpiresAt" TIMESTAMPTZ(6),
    "lastErrorCode" TEXT,
    "acceptedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pi_preparation_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pi_preparation_confirmation_unique" ON "PaperImplementationExperimentPreparationReceipt"("confirmationRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "pi_preparation_revision_unique" ON "PaperImplementationExperimentPreparationReceipt"("completedRevisionId");

-- CreateIndex
CREATE INDEX "pi_preparation_pending_idx" ON "PaperImplementationExperimentPreparationReceipt"("completedRevisionId", "leaseExpiresAt", "acceptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "pi_preparation_business_unique" ON "PaperImplementationExperimentPreparationReceipt"("implementationProjectId", "validationCycleId", "branchKey", "businessIdempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "pivc_owner_exact_unique" ON "PaperImplementationValidationCycle"("id", "implementationProjectId");

CREATE UNIQUE INDEX "pihcr_owner_exact_unique" ON "PaperImplementationHumanConfirmationRecord"("id", "implementationProjectId");

-- AddForeignKey
ALTER TABLE "PaperImplementationExperimentPreparationReceipt" ADD CONSTRAINT "pi_preparation_cycle_fkey" FOREIGN KEY ("validationCycleId", "implementationProjectId") REFERENCES "PaperImplementationValidationCycle"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationExperimentPreparationReceipt" ADD CONSTRAINT "pi_preparation_confirmation_fkey" FOREIGN KEY ("confirmationRecordId", "implementationProjectId") REFERENCES "PaperImplementationHumanConfirmationRecord"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationExperimentPreparationReceipt" ADD CONSTRAINT "pi_preparation_revision_fkey" FOREIGN KEY ("completedBranchId", "completedRevisionId") REFERENCES "PaperImplementationExperimentWorkOrderRevisionV2"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "PaperImplementationExperimentPreparationReceipt"
  ADD CONSTRAINT "pi_preparation_hash_check" CHECK (
    "commandHash" ~ '^sha256:[a-f0-9]{64}$' AND "sourceHash" ~ '^sha256:[a-f0-9]{64}$'),
  ADD CONSTRAINT "pi_preparation_lease_check" CHECK (
    "leaseVersion" >= 0 AND (("leaseOwner" IS NULL AND "leaseExpiresAt" IS NULL)
      OR ("leaseOwner" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL))),
  ADD CONSTRAINT "pi_preparation_completion_check" CHECK (
    ("completedBranchId" IS NULL AND "completedRevisionId" IS NULL)
    OR ("completedBranchId" IS NOT NULL AND "completedRevisionId" IS NOT NULL
      AND "leaseOwner" IS NULL AND "leaseExpiresAt" IS NULL));
