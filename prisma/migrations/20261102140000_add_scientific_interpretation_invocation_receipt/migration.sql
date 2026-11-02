-- CreateTable
CREATE TABLE "PaperImplementationScientificInterpretationInvocationReceipt" (
    "id" TEXT NOT NULL,
    "implementationProjectId" TEXT NOT NULL,
    "validationCycleId" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "watermarkHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "executionSequence" INTEGER NOT NULL,
    "businessIdempotencyKey" TEXT NOT NULL,
    "previousReceiptId" TEXT,
    "inputHash" TEXT NOT NULL,
    "inputJson" JSONB NOT NULL,
    "runtimeRunId" TEXT NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6) NOT NULL,
    "leaseOwner" TEXT,
    "leaseVersion" INTEGER NOT NULL DEFAULT 0,
    "leaseExpiresAt" TIMESTAMPTZ(6),
    "snapshotJson" JSONB,
    "snapshotHash" TEXT,
    "dispatchedAt" TIMESTAMPTZ(6),
    "requestJson" JSONB,
    "requestHash" TEXT,
    "invocationJson" JSONB,
    "invocationHash" TEXT,
    "rolePlanJson" JSONB,
    "rolePlanHash" TEXT,
    "finalPlanJson" JSONB,
    "finalPlanHash" TEXT,
    "roleArtifactId" TEXT,
    "roleAdmissionId" TEXT,
    "finalArtifactId" TEXT,
    "finalAdmissionId" TEXT,
    "resultJson" JSONB,
    "resultHash" TEXT,
    "lastErrorCode" TEXT,

    CONSTRAINT "pi_scientific_invocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pi_scientific_invocation_successor_unique" ON "PaperImplementationScientificInterpretationInvocationReceipt"("previousReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "pi_scientific_invocation_runtime_unique" ON "PaperImplementationScientificInterpretationInvocationReceipt"("runtimeRunId");

-- CreateIndex
CREATE INDEX "pi_scientific_invocation_cycle_idx" ON "PaperImplementationScientificInterpretationInvocationReceipt"("validationCycleId", "acceptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "pi_scientific_invocation_subject_unique" ON "PaperImplementationScientificInterpretationInvocationReceipt"("implementationProjectId", "validationCycleId", "watermarkHash", "purpose", "executionSequence");

-- CreateIndex
CREATE UNIQUE INDEX "pi_scientific_invocation_command_unique" ON "PaperImplementationScientificInterpretationInvocationReceipt"("implementationProjectId", "validationCycleId", "businessIdempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "pi_scientific_invocation_retry_scope_unique" ON "PaperImplementationScientificInterpretationInvocationReceipt"("id", "implementationProjectId", "validationCycleId", "watermarkHash", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "pi_preparation_invocation_scope_unique" ON "PaperImplementationExperimentPreparationReceipt"("id", "implementationProjectId", "validationCycleId");

-- CreateIndex
CREATE UNIQUE INDEX "pi_runtime_admission_invocation_scope_unique" ON "PaperImplementationRuntimeAdmissionRecord"("id", "implementationProjectId", "runtimeArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "pi_runtime_artifact_owner_unique" ON "PaperImplementationRuntimeArtifact"("id", "implementationProjectId");

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_cycle_fkey" FOREIGN KEY ("validationCycleId", "implementationProjectId") REFERENCES "PaperImplementationValidationCycle"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_preparation_fkey" FOREIGN KEY ("preparationId", "implementationProjectId", "validationCycleId") REFERENCES "PaperImplementationExperimentPreparationReceipt"("id", "implementationProjectId", "validationCycleId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_previous_fkey" FOREIGN KEY ("previousReceiptId", "implementationProjectId", "validationCycleId", "watermarkHash", "purpose") REFERENCES "PaperImplementationScientificInterpretationInvocationReceipt"("id", "implementationProjectId", "validationCycleId", "watermarkHash", "purpose") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_role_fkey" FOREIGN KEY ("roleArtifactId", "implementationProjectId") REFERENCES "PaperImplementationRuntimeArtifact"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_final_fkey" FOREIGN KEY ("finalArtifactId", "implementationProjectId") REFERENCES "PaperImplementationRuntimeArtifact"("id", "implementationProjectId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_role_admission_fkey" FOREIGN KEY ("roleAdmissionId", "implementationProjectId", "roleArtifactId") REFERENCES "PaperImplementationRuntimeAdmissionRecord"("id", "implementationProjectId", "runtimeArtifactId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt" ADD CONSTRAINT "pi_scientific_invocation_final_admission_fkey" FOREIGN KEY ("finalAdmissionId", "implementationProjectId", "finalArtifactId") REFERENCES "PaperImplementationRuntimeAdmissionRecord"("id", "implementationProjectId", "runtimeArtifactId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PaperImplementationScientificInterpretationInvocationReceipt"
  ADD CONSTRAINT "pi_scientific_invocation_subject_check" CHECK (
    "purpose" = 'scientific-closure-interpretation@v1'
    AND "watermarkHash" ~ '^sha256:[0-9a-f]{64}$'
    AND "executionSequence" > 0
    AND (("executionSequence" = 1 AND "previousReceiptId" IS NULL)
      OR ("executionSequence" > 1 AND "previousReceiptId" IS NOT NULL))
  ),
  ADD CONSTRAINT "pi_scientific_invocation_lease_check" CHECK (
    "leaseVersion" >= 0 AND (("leaseOwner" IS NULL AND "leaseExpiresAt" IS NULL)
      OR ("leaseOwner" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL))
  ),
  ADD CONSTRAINT "pi_scientific_invocation_payload_check" CHECK (
    ("snapshotJson" IS NULL) = ("snapshotHash" IS NULL)
    AND ("requestJson" IS NULL) = ("requestHash" IS NULL)
    AND ("invocationJson" IS NULL) = ("invocationHash" IS NULL)
    AND ("rolePlanJson" IS NULL) = ("rolePlanHash" IS NULL)
    AND ("finalPlanJson" IS NULL) = ("finalPlanHash" IS NULL)
    AND ("resultJson" IS NULL) = ("resultHash" IS NULL)
    AND ("dispatchedAt" IS NULL) = ("requestHash" IS NULL)
    AND ("requestHash" IS NULL OR "snapshotHash" IS NOT NULL)
    AND ("invocationHash" IS NULL OR "snapshotHash" IS NOT NULL)
    AND ("roleArtifactId" IS NULL) = ("roleAdmissionId" IS NULL)
    AND ("finalArtifactId" IS NULL) = ("finalAdmissionId" IS NULL)
    AND ("roleArtifactId" IS NULL OR "rolePlanHash" IS NOT NULL)
    AND ("finalArtifactId" IS NULL OR "finalPlanHash" IS NOT NULL)
    AND ("resultHash" IS NULL OR ("snapshotHash" IS NOT NULL AND "roleArtifactId" IS NOT NULL AND "leaseOwner" IS NULL))
  );

