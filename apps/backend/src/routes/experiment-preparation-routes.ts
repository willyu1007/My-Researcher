import { Ajv, type ValidateFunction } from 'ajv';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  experimentPreparationIntentSchema, acceptExperimentPreparationRequestSchema,
  type ExperimentPreparationIntent, type AcceptExperimentPreparationRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type { ExperimentPreparationService } from '../services/experiment-preparation-service.js';
import { AppError } from '../errors/app-error.js';

type Scope = { project: string; cycle: string; id?: string };
const scopeSchema = { type: 'object', additionalProperties: false, required: ['project', 'cycle'],
  properties: { project: { type: 'string', minLength: 1 }, cycle: { type: 'string', minLength: 1 }, id: { type: 'string', minLength: 1 } } } as const;
const ajv = new Ajv({ strict: false, removeAdditional: false });
function validateBeforeStripping(schema: object) {
  const validate: ValidateFunction = ajv.compile(schema);
  return async (request: FastifyRequest) => {
    if (!validate(request.body)) throw new AppError(400, 'INVALID_PAYLOAD', 'Preparation command contains invalid or unknown fields.');
  };
}
export async function registerExperimentPreparationRoutes(app: FastifyInstance, service: ExperimentPreparationService | null, enabled: () => boolean) {
  const base = '/paper-implementation/projects/:project/validation-cycles/:cycle/experiment-preparations';
  const onRequest = async () => {
    if (!enabled() || !service) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Experiment preparation is disabled.', { reason_code: 'EXPERIMENT_CONTINUITY_DISABLED' });
  };
  const onReadOrReplay = async () => { if (!service) await onRequest(); };
  const errorHandler = (error: Error, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) return reply.status(error.statusCode).send({ error: { code: error.errorCode, message: error.message, details: error.details } });
    if ('statusCode' in error && typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: { code: 'INVALID_PAYLOAD', message: 'Invalid preparation request.' } });
    }
    request.log.error({ err: error }, 'experiment preparation failed');
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Experiment preparation failed.' } });
  };
  app.post<{ Params: Scope; Body: ExperimentPreparationIntent }>(`${base}/preview`, {
    onRequest, errorHandler, schema: { params: scopeSchema, body: experimentPreparationIntentSchema },
    preValidation: validateBeforeStripping(experimentPreparationIntentSchema),
  }, async (request) => service!.preview(request.params.project, request.params.cycle, request.body));
  app.post<{ Params: Scope; Body: AcceptExperimentPreparationRequest }>(base, {
    onRequest: onReadOrReplay, errorHandler, schema: { params: scopeSchema, body: acceptExperimentPreparationRequestSchema },
    preValidation: validateBeforeStripping(acceptExperimentPreparationRequestSchema),
  }, async (request, reply) => reply.code(201).send(await service!.accept(request.params.project, request.params.cycle, request.body)));
  // Stored receipts stay readable when new preparation effects are disabled.
  app.get<{ Params: Scope & { id: string } }>(`${base}/:id`, {
    onRequest: onReadOrReplay, errorHandler,
    schema: { params: { ...scopeSchema, required: ['project', 'cycle', 'id'] } },
  }, async (request) => service!.get(request.params.project, request.params.cycle, request.params.id));
}
