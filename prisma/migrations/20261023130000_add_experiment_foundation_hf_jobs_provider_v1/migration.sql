-- Additive provider and bundle domains; historical fake and Aliyun rows remain valid.
ALTER TABLE "ExperimentFoundationExecutionBundleDraftV2"
  DROP CONSTRAINT "ef_execution_bundle_draft_schema_check",
  ADD CONSTRAINT "ef_execution_bundle_draft_schema_check" CHECK (
    "schemaVersion" IN ('v1', 'v2', 'v3')
    AND "draftSnapshotJson"->>'execution_bundle_schema_version' = "schemaVersion"
  );
ALTER TABLE "ExperimentFoundationExecutionBundleRevisionV2"
  DROP CONSTRAINT "ef_execution_bundle_revision_schema_check",
  ADD CONSTRAINT "ef_execution_bundle_revision_schema_check" CHECK (
    "schemaVersion" IN ('v1', 'v2', 'v3')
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
  );
-- External refs live in JSON; existing DB checks constrain presence/schema v1,
-- not provider ref_type. The typed repository validates the exact HF JSON/hash.
