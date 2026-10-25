import * as assets from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import * as bundles from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import { experimentFoundationExecutionAuthorizationV2ErrorResponseSchema } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';

const id = { type: 'string', minLength: 1 } as const;
const version = { type: 'integer', minimum: 1, maximum: 2_147_483_647 } as const;
const nullableVersion = { anyOf: [version, { type: 'null' }] } as const;
const hash = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' } as const;
const assetType = { type: 'string', enum: [...assets.EXPERIMENT_FOUNDATION_V2_ASSET_TYPES] } as const;
const draftContent = { anyOf: [
  assets.experimentFoundationV2DatasetDraftContentV1Schema,
  assets.experimentFoundationV2DataPolicyDraftContentV1Schema,
  assets.experimentFoundationV2MetricDefinitionDraftContentV1Schema,
  assets.experimentFoundationV2BenchmarkDraftContentV1Schema,
  assets.experimentFoundationV2EvaluationProtocolDraftContentV2Schema,
] } as const;

export const assetAuthoringV2TypeParamsSchema = {
  type: 'object', additionalProperties: false, required: ['asset_type'], properties: { asset_type: assetType },
} as const;
export const assetAuthoringV2ParamsSchema = {
  ...assetAuthoringV2TypeParamsSchema, required: ['asset_type', 'logical_id'],
  properties: { asset_type: assetType, logical_id: id },
} as const;
export const assetAuthoringV2RevisionParamsSchema = {
  ...assetAuthoringV2ParamsSchema, required: ['asset_type', 'logical_id', 'revision'],
  properties: { ...assetAuthoringV2ParamsSchema.properties, revision: id },
} as const;
export const assetAuthoringV2CreateRequestSchema = {
  type: 'object', additionalProperties: false, required: ['logical_id', 'draft_content'],
  properties: { logical_id: id, draft_content: draftContent },
} as const;
export const assetAuthoringV2UpdateRequestSchema = {
  type: 'object', additionalProperties: false, required: ['expected_state_version', 'draft_content'],
  properties: { expected_state_version: version, draft_content: draftContent },
} as const;
export const assetAuthoringV2FreezeRequestSchema = assets.experimentFoundationV2FreezeDraftRequestSchema;
export const assetAuthoringV2LifecycleRequestSchema = {
  type: 'object', additionalProperties: false,
  required: ['revision_sequence', 'content_hash', 'expected_projection_state_version', 'event_type', 'reason_code'],
  properties: {
    revision_sequence: version, content_hash: hash, expected_projection_state_version: nullableVersion,
    event_type: { type: 'string', enum: [...assets.EXPERIMENT_FOUNDATION_V2_LIFECYCLE_EVENT_TYPES] },
    reason_code: id, note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
} as const;
export const assetAuthoringV2ReadinessRequestSchema = {
  type: 'object', additionalProperties: false, required: ['target'],
  properties: { target: assets.experimentFoundationV2ExactAssetRevisionRefSchema },
} as const;
export const assetAuthoringV2BundleParamsSchema = {
  type: 'object', additionalProperties: false, required: ['logical_id'], properties: { logical_id: id },
} as const;
export const assetAuthoringV2BundleDraftRequestSchema = {
  type: 'object', additionalProperties: false, required: ['display_name', 'expected_draft_version', 'draft_content'],
  properties: { display_name: id, expected_draft_version: nullableVersion,
    draft_content: bundles.experimentFoundationExecutionBundleContentSchema },
} as const;
export const assetAuthoringV2BundleFreezeRequestSchema = {
  type: 'object', additionalProperties: false, required: ['expected_draft_version'],
  properties: { expected_draft_version: version },
} as const;
export const assetAuthoringV2ErrorResponseSchema = experimentFoundationExecutionAuthorizationV2ErrorResponseSchema;

export const assetAuthoringV2IdentityResponseSchema = { anyOf: ([
  ['Dataset', assets.experimentFoundationDatasetV2Schema],
  ['DataPolicy', assets.experimentFoundationDataPolicyV2Schema],
  ['MetricDefinition', assets.experimentFoundationMetricDefinitionV2Schema],
  ['Benchmark', assets.experimentFoundationBenchmarkV2Schema],
  ['EvaluationProtocol', assets.experimentFoundationEvaluationProtocolV2Schema],
] as const).map(([type, schema]) => ({ type: 'object', required: ['asset_type', 'asset'],
  properties: { asset_type: { const: type }, asset: schema } })) };
export const assetAuthoringV2FreezeResponseSchema = {
  type: 'object', required: ['revision', 'exact_ref', 'replayed'], properties: {
    revision: { anyOf: ([
      ['Dataset', assets.experimentFoundationDatasetRevisionV2Schema],
      ['DataPolicy', assets.experimentFoundationDataPolicyRevisionV2Schema],
      ['MetricDefinition', assets.experimentFoundationMetricDefinitionRevisionV2Schema],
      ['Benchmark', assets.experimentFoundationBenchmarkRevisionV2Schema],
      ['EvaluationProtocol', assets.experimentFoundationEvaluationProtocolRevisionV2Schema],
    ] as const).map(([type, schema]) => ({ type: 'object', required: ['asset_type', 'revision'],
      properties: { asset_type: { const: type }, revision: schema } })) },
    exact_ref: assets.experimentFoundationV2ExactAssetRevisionRefSchema, replayed: { type: 'boolean' },
  },
};
export const assetAuthoringV2ReadinessResponseSchema = {
  type: 'object', required: ['attestation', 'dependencies', 'replayed'], properties: {
    attestation: assets.experimentFoundationReadinessAttestationV2Schema,
    dependencies: { type: 'array', items: assets.experimentFoundationReadinessDependencyV2Schema }, replayed: { type: 'boolean' },
  },
} as const;
export const assetAuthoringV2BundleDraftResponseSchema = {
  type: 'object', required: ['identity', 'draft', 'replayed'], properties: {
    identity: bundles.experimentFoundationExecutionBundleIdentityV2Schema,
    draft: bundles.experimentFoundationExecutionBundleDraftV2Schema, replayed: { type: 'boolean' },
  },
} as const;
export const assetAuthoringV2BundleFreezeResponseSchema = {
  type: 'object', required: ['identity', 'draft', 'revision', 'lifecycle_event', 'lifecycle_projection', 'readiness', 'replayed'], properties: {
    ...assetAuthoringV2BundleDraftResponseSchema.properties,
    revision: bundles.experimentFoundationExecutionBundleRevisionV2Schema,
    lifecycle_event: bundles.experimentFoundationExecutionBundleLifecycleEventV2Schema,
    lifecycle_projection: bundles.experimentFoundationExecutionBundleLifecycleProjectionV2Schema,
    readiness: bundles.experimentFoundationExecutionBundleReadinessV2Schema,
  },
} as const;

export const assetAuthoringV2LifecycleResponseSchema = {
  type: 'object', required: ['event', 'projection'], properties: {
    event: { type: 'object', required: ['lifecycle_event_id', 'asset', 'lifecycle_sequence', 'event_type', 'reason_code', 'note', 'occurred_at'],
      properties: { lifecycle_event_id: id, asset: assets.experimentFoundationV2ExactAssetRevisionRefSchema,
        lifecycle_sequence: version, event_type: assetAuthoringV2LifecycleRequestSchema.properties.event_type,
        reason_code: id, note: assetAuthoringV2LifecycleRequestSchema.properties.note, occurred_at: id } },
    projection: { type: 'object', required: ['asset', 'projection_state_version', 'lifecycle_sequence', 'lifecycle_status', 'location_available', 'source_event_id', 'updated_at'],
      properties: { asset: assets.experimentFoundationV2ExactAssetRevisionRefSchema,
        projection_state_version: version, lifecycle_sequence: version,
        lifecycle_status: { type: 'string', enum: [...assets.EXPERIMENT_FOUNDATION_V2_LIFECYCLE_STATUSES] },
        location_available: { type: 'boolean' }, source_event_id: id, updated_at: id } },
  },
} as const;
