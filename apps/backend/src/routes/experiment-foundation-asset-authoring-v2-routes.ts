import { Ajv } from 'ajv';
import type { FastifyError, FastifyInstance } from 'fastify';
import type {
  ExperimentFoundationAssetAuthoringV2Controller, AssetTypeParams, AssetParams, RevisionParams,
  CreateBody, UpdateBody, FreezeBody, LifecycleBody, ReadinessBody, BundleParams, BundleDraftBody, BundleFreezeBody,
} from '../controllers/experiment-foundation-asset-authoring-v2-controller.js';
import * as schemas from './experiment-foundation-asset-authoring-v2-schemas.js';

export async function registerExperimentFoundationAssetAuthoringV2Routes(
  fastify: FastifyInstance, controller: ExperimentFoundationAssetAuthoringV2Controller,
  options: { enabled: () => boolean },
): Promise<void> {
  // This plugin owns a strict validator: Fastify's default removeAdditional silently
  // drops caller-authored authority, including fields nested in semantic content.
  await fastify.register(async (app) => {
    const ajv = new Ajv({ allErrors: true, strict: false, removeAdditional: false, coerceTypes: false });
    app.setValidatorCompiler(({ schema }) => ajv.compile(schema));
    app.addHook('onRequest', async (_request, reply) => {
      if (!options.enabled()) return reply.status(409).send({ error: {
        code: 'VERSION_CONFLICT', message: 'ExperimentFoundation v2 asset authoring is disabled.',
        details: { reason_code: 'EF_V2_ASSET_AUTHORING_DISABLED' },
      } });
    });
    app.setErrorHandler(async (error: FastifyError, request, reply) => {
      if (error.validation || (error.statusCode !== undefined && error.statusCode < 500)) {
        return reply.status(400).send({ error: { code: 'INVALID_PAYLOAD', message: 'Asset authoring request failed schema validation.',
          details: { reason_code: 'V2_TYPED_SNAPSHOT_INVALID' } } });
      }
      request.log.error({ err: error }, 'asset authoring route failed');
      return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected asset authoring route failure.' } });
    });
    const errorResponses = { 400: schemas.assetAuthoringV2ErrorResponseSchema, 404: schemas.assetAuthoringV2ErrorResponseSchema,
      409: schemas.assetAuthoringV2ErrorResponseSchema, 422: schemas.assetAuthoringV2ErrorResponseSchema,
      500: schemas.assetAuthoringV2ErrorResponseSchema };
    const responses = (schema: object) => ({ ...errorResponses, 200: schema, 201: schema });
    const base = '/experiment-foundation/v2';
    app.post<{ Params: AssetTypeParams; Body: CreateBody }>(`${base}/assets/:asset_type/drafts`, {
      schema: { params: schemas.assetAuthoringV2TypeParamsSchema, body: schemas.assetAuthoringV2CreateRequestSchema, response: responses(schemas.assetAuthoringV2IdentityResponseSchema) },
    }, controller.create);
    app.put<{ Params: AssetParams; Body: UpdateBody }>(`${base}/assets/:asset_type/:logical_id/draft`, {
      schema: { params: schemas.assetAuthoringV2ParamsSchema, body: schemas.assetAuthoringV2UpdateRequestSchema, response: responses(schemas.assetAuthoringV2IdentityResponseSchema) },
    }, controller.update);
    app.post<{ Params: AssetParams; Body: FreezeBody }>(`${base}/assets/:asset_type/:logical_id/freeze`, {
      schema: { params: schemas.assetAuthoringV2ParamsSchema, body: schemas.assetAuthoringV2FreezeRequestSchema, response: responses(schemas.assetAuthoringV2FreezeResponseSchema) },
    }, controller.freeze);
    app.post<{ Params: RevisionParams; Body: LifecycleBody }>(`${base}/assets/:asset_type/:logical_id/revisions/:revision/lifecycle-events`, {
      schema: { params: schemas.assetAuthoringV2RevisionParamsSchema, body: schemas.assetAuthoringV2LifecycleRequestSchema, response: responses(schemas.assetAuthoringV2LifecycleResponseSchema) },
    }, controller.lifecycle);
    app.post<{ Body: ReadinessBody }>(`${base}/readiness-attestations`, {
      schema: { body: schemas.assetAuthoringV2ReadinessRequestSchema, response: responses(schemas.assetAuthoringV2ReadinessResponseSchema) },
    }, controller.readiness);
    app.put<{ Params: BundleParams; Body: BundleDraftBody }>(`${base}/execution-bundles/:logical_id/draft`, {
      schema: { params: schemas.assetAuthoringV2BundleParamsSchema, body: schemas.assetAuthoringV2BundleDraftRequestSchema, response: responses(schemas.assetAuthoringV2BundleDraftResponseSchema) },
    }, controller.putBundle);
    app.post<{ Params: BundleParams; Body: BundleFreezeBody }>(`${base}/execution-bundles/:logical_id/freeze`, {
      schema: { params: schemas.assetAuthoringV2BundleParamsSchema, body: schemas.assetAuthoringV2BundleFreezeRequestSchema, response: responses(schemas.assetAuthoringV2BundleFreezeResponseSchema) },
    }, controller.freezeBundle);
  });
}
