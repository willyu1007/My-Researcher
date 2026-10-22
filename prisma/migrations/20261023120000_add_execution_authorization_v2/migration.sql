CREATE TABLE "ExperimentFoundationExecutionAuthorizationV2" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerNamespace" TEXT NOT NULL,
    "implementationProjectId" TEXT NOT NULL,
    "spendCeilingMicroUsd" BIGINT NOT NULL,
    "allowedFlavors" TEXT[],
    "maxConcurrency" INTEGER NOT NULL,
    "maxTimeoutSeconds" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "issuedAt" TIMESTAMPTZ(6) NOT NULL,
    "revokedAt" TIMESTAMPTZ(6),
    "revocationReason" TEXT,
    "stateVersion" INTEGER NOT NULL,
    CONSTRAINT "ef_execution_authorization_v2_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExperimentFoundationExecutionReservationV2" (
    "id" TEXT NOT NULL,
    "authorizationId" TEXT NOT NULL,
    "executionAttemptId" TEXT NOT NULL,
    "flavor" TEXT NOT NULL,
    "unitCostMicroUsdPerMinute" BIGINT NOT NULL,
    "timeoutSeconds" INTEGER NOT NULL,
    "reservedMicroUsd" BIGINT NOT NULL,
    "state" TEXT NOT NULL,
    "settledMicroUsd" BIGINT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL,
    "settledAt" TIMESTAMPTZ(6),
    CONSTRAINT "ef_execution_reservation_v2_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExperimentFoundationExecutionAuthorizationCommandReceiptV2" (
    "id" TEXT NOT NULL,
    "businessIdempotencyKey" TEXT NOT NULL,
    "commandHash" TEXT NOT NULL,
    "authorizationId" TEXT NOT NULL,
    "resultJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ef_execution_auth_receipt_v2_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ef_execution_authorization_v2_scope_idx" ON "ExperimentFoundationExecutionAuthorizationV2"("provider", "providerNamespace", "implementationProjectId", "revokedAt");
CREATE INDEX "ef_execution_authorization_v2_project_idx" ON "ExperimentFoundationExecutionAuthorizationV2"("implementationProjectId", "issuedAt");
CREATE UNIQUE INDEX "ef_execution_reservation_v2_attempt_key" ON "ExperimentFoundationExecutionReservationV2"("executionAttemptId");
CREATE INDEX "ef_execution_reservation_v2_authorization_state_idx" ON "ExperimentFoundationExecutionReservationV2"("authorizationId", "state");
CREATE UNIQUE INDEX "ef_execution_auth_receipt_v2_business_key" ON "ExperimentFoundationExecutionAuthorizationCommandReceiptV2"("businessIdempotencyKey");

ALTER TABLE "ExperimentFoundationExecutionReservationV2" ADD CONSTRAINT "ef_execution_reservation_v2_authorization_fkey" FOREIGN KEY ("authorizationId") REFERENCES "ExperimentFoundationExecutionAuthorizationV2"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ExperimentFoundationExecutionReservationV2" ADD CONSTRAINT "ef_execution_reservation_v2_attempt_fkey" FOREIGN KEY ("executionAttemptId") REFERENCES "ExperimentFoundationExecutionAttemptV2"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ExperimentFoundationExecutionAuthorizationCommandReceiptV2" ADD CONSTRAINT "ef_execution_auth_receipt_v2_authorization_fkey" FOREIGN KEY ("authorizationId") REFERENCES "ExperimentFoundationExecutionAuthorizationV2"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "ExperimentFoundationExecutionAuthorizationV2" ADD CONSTRAINT "ef_execution_authorization_v2_shape_check" CHECK (
    "provider" = 'hf_jobs'
    AND "spendCeilingMicroUsd" > 0
    AND cardinality("allowedFlavors") BETWEEN 1 AND 16
    AND "maxConcurrency" BETWEEN 1 AND 16
    AND "maxTimeoutSeconds" BETWEEN 60 AND 604800
    AND "stateVersion" >= 0
    AND (("revokedAt" IS NULL) = ("revocationReason" IS NULL))
);
ALTER TABLE "ExperimentFoundationExecutionReservationV2" ADD CONSTRAINT "ef_execution_reservation_v2_shape_check" CHECK (
    "unitCostMicroUsdPerMinute" > 0
    AND "timeoutSeconds" > 0
    AND "reservedMicroUsd" > 0
    AND (
        ("state" = 'reserved' AND "settledMicroUsd" IS NULL AND "settledAt" IS NULL)
        OR ("state" = 'settled' AND "settledMicroUsd" BETWEEN 0 AND "reservedMicroUsd" AND "settledAt" IS NOT NULL)
    )
);
