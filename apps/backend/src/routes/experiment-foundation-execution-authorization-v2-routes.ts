import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  experimentFoundationExecutionAuthorizationV2CommandResponseSchema,
  experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
  experimentFoundationExecutionAuthorizationV2IssueRequestSchema,
  experimentFoundationExecutionAuthorizationV2RevokeRequestSchema,
  experimentFoundationExecutionAuthorizationV2ReadResponseSchema,
  experimentFoundationExecutionAuthorizationV2ListResponseSchema,
  experimentFoundationExecutionAuthorizationV2ParamsSchema,
  experimentFoundationExecutionAuthorizationV2ProjectParamsSchema,
  type ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  type ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type {
  ExperimentFoundationExecutionAuthorizationV2Controller,
  ExperimentFoundationExecutionAuthorizationV2Params,
  ExperimentFoundationExecutionAuthorizationV2ProjectParams,
} from '../controllers/experiment-foundation-execution-authorization-v2-controller.js';

const errorResponses = {
  400: experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
  403: experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
  404: experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
  409: experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
  500: experimentFoundationExecutionAuthorizationV2ErrorResponseSchema,
};

const providerIdentityResponseSchema = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['provider', 'verified', 'provider_namespace'],
      properties: {
        provider: { type: 'string', const: 'hf_jobs' },
        verified: { type: 'boolean', const: true },
        provider_namespace: { type: 'string', minLength: 1 },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['provider', 'verified', 'reason_code'],
      properties: {
        provider: { type: 'string', const: 'hf_jobs' },
        verified: { type: 'boolean', const: false },
        reason_code: { type: 'string', const: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE' },
      },
    },
  ],
} as const;

export async function registerExperimentFoundationExecutionAuthorizationV2Routes(
  fastify: FastifyInstance,
  controller: ExperimentFoundationExecutionAuthorizationV2Controller,
  options?: { assertPrivilegedRequest?: (request: FastifyRequest) => void },
): Promise<void> {
  const base = '/experiment-foundation/v2/execution-authorizations';
  fastify.get('/experiment-foundation/v2/provider-identity', {
    schema: {
      response: {
        200: providerIdentityResponseSchema,
        ...errorResponses,
      },
    },
    preHandler: async (request, reply) => {
      if (!options?.assertPrivilegedRequest) {
        await reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Privileged desktop authentication is required to check HF provider identity.',
          },
        });
        return;
      }
      try {
        options.assertPrivilegedRequest(request);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Forbidden.';
        await reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message,
          },
        });
      }
    },
    errorHandler: handleRouteError,
  }, controller.providerIdentity);
  fastify.post<{ Body: ExperimentFoundationExecutionAuthorizationV2IssueRequest }>(base, {
    schema: { body: experimentFoundationExecutionAuthorizationV2IssueRequestSchema, response: {
      200: experimentFoundationExecutionAuthorizationV2CommandResponseSchema,
      201: experimentFoundationExecutionAuthorizationV2CommandResponseSchema, ...errorResponses,
    } }, preValidation: validateExactPayload, errorHandler: handleRouteError,
  }, controller.issue);
  fastify.post<{ Params: ExperimentFoundationExecutionAuthorizationV2Params; Body: ExperimentFoundationExecutionAuthorizationV2RevokeRequest }>(`${base}/:authorization_id/revocations`, {
    schema: { params: experimentFoundationExecutionAuthorizationV2ParamsSchema, body: experimentFoundationExecutionAuthorizationV2RevokeRequestSchema,
      response: { 200: experimentFoundationExecutionAuthorizationV2CommandResponseSchema, ...errorResponses } },
    preValidation: validateExactPayload, errorHandler: handleRouteError,
  }, controller.revoke);
  fastify.get<{ Params: ExperimentFoundationExecutionAuthorizationV2Params }>(`${base}/:authorization_id`, {
    schema: { params: experimentFoundationExecutionAuthorizationV2ParamsSchema,
      response: { 200: experimentFoundationExecutionAuthorizationV2ReadResponseSchema, ...errorResponses } }, errorHandler: handleRouteError,
  }, controller.get);
  fastify.get<{ Params: ExperimentFoundationExecutionAuthorizationV2ProjectParams }>('/experiment-foundation/v2/implementation-projects/:implementation_project_id/execution-authorizations', {
    schema: { params: experimentFoundationExecutionAuthorizationV2ProjectParamsSchema,
      response: { 200: experimentFoundationExecutionAuthorizationV2ListResponseSchema, ...errorResponses } }, errorHandler: handleRouteError,
  }, controller.list);
}

// Fastify's default removeAdditional would otherwise silently discard caller-authored authority.
async function validateExactPayload(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const properties = request.routeOptions.url?.endsWith('/revocations')
    ? experimentFoundationExecutionAuthorizationV2RevokeRequestSchema.properties
    : experimentFoundationExecutionAuthorizationV2IssueRequestSchema.properties;
  if (typeof request.body === 'object' && request.body !== null
    && Object.keys(request.body).some((key) => !Object.hasOwn(properties, key))) {
    await reply.status(400).send({ error: { code: 'INVALID_PAYLOAD', message: 'Unknown execution authorization field.', details: { reason_code: 'EXECUTION_AUTHORIZATION_COMMAND_INVALID' } } });
  }
}

async function handleRouteError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (error.validation) {
    await reply.status(400).send({ error: { code: 'INVALID_PAYLOAD', message: 'Execution authorization request failed schema validation.', details: { reason_code: 'EXECUTION_AUTHORIZATION_COMMAND_INVALID' } } });
    return;
  }
  request.log.error({ err: error }, 'execution authorization route failed');
  await reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected execution authorization route failure.' } });
}
