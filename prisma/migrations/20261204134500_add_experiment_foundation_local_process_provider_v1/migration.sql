-- Additive local_process provider and ExecutionBundle v4 domains;
-- historical fake, Aliyun, and HF Jobs rows and constraints remain valid.
ALTER TABLE "ExperimentFoundationExecutionBundleDraftV2"
  DROP CONSTRAINT "ef_execution_bundle_draft_schema_check",
  ADD CONSTRAINT "ef_execution_bundle_draft_schema_check" CHECK (
    "schemaVersion" IN ('v1', 'v2', 'v3', 'v4')
    AND "draftSnapshotJson"->>'execution_bundle_schema_version' = "schemaVersion"
  );

ALTER TABLE "ExperimentFoundationExecutionBundleRevisionV2"
  DROP CONSTRAINT "ef_execution_bundle_revision_schema_check",
  ADD CONSTRAINT "ef_execution_bundle_revision_schema_check" CHECK (
    "schemaVersion" IN ('v1', 'v2', 'v3', 'v4')
    AND "revisionJson"->>'execution_bundle_schema_version' = "schemaVersion"
  );

ALTER TABLE "ExperimentFoundationProviderPayloadV2"
  DROP CONSTRAINT "ef_provider_payload_exact_tuple_check",
  ADD CONSTRAINT "ef_provider_payload_exact_tuple_check" CHECK (
    ("payloadSchemaVersion" = 'FakeAliyunPaiDlcSubmitPayload@v1'
      AND "adapterIdentity" = 'deterministic_fake_aliyun_pai_dlc@v1'
      AND "executionMode" = 'simulation' AND "provenance" = 'non_production_fake_provider')
    OR ("payloadSchemaVersion" = 'AliyunPaiDlcCreateJobPayload@v1'
      AND "adapterIdentity" = 'aliyun_pai_dlc_official_sdk@v1'
      AND "executionMode" = 'real_provider' AND "provenance" = 'real_provider')
    OR ("payloadSchemaVersion" = 'HfJobsCreateJobPayload@v1'
      AND "adapterIdentity" = 'hf_jobs_http@v1'
      AND "executionMode" = 'real_provider' AND "provenance" = 'real_provider')
    OR ("payloadSchemaVersion" = 'LocalProcessRunPayload@v1'
      AND "adapterIdentity" = 'local_process_runner@v1'
      AND "executionMode" = 'real_provider' AND "provenance" = 'real_provider')
  );

ALTER TABLE "ExperimentFoundationExecutionAuthorizationV2"
  DROP CONSTRAINT "ef_execution_authorization_v2_shape_check",
  ADD CONSTRAINT "ef_execution_authorization_v2_shape_check" CHECK (
    (
      ("provider" = 'hf_jobs' AND "spendCeilingMicroUsd" > 0)
      OR ("provider" = 'local_process' AND "spendCeilingMicroUsd" >= 0)
    )
    AND cardinality("allowedFlavors") BETWEEN 1 AND 16
    AND "maxConcurrency" BETWEEN 1 AND 16
    AND "maxTimeoutSeconds" BETWEEN 60 AND 604800
    AND "stateVersion" >= 0
    AND (("revokedAt" IS NULL) = ("revocationReason" IS NULL))
  );

ALTER TABLE "ExperimentFoundationExecutionReservationV2"
  DROP CONSTRAINT "ef_execution_reservation_v2_shape_check",
  ADD CONSTRAINT "ef_execution_reservation_v2_shape_check" CHECK (
    "unitCostMicroUsdPerMinute" >= 0
    AND "timeoutSeconds" > 0
    AND "reservedMicroUsd" >= 0
    AND (
      ("state" = 'reserved' AND "settledMicroUsd" IS NULL AND "settledAt" IS NULL)
      OR ("state" = 'settled' AND "settledMicroUsd" BETWEEN 0 AND "reservedMicroUsd" AND "settledAt" IS NOT NULL)
    )
  );
