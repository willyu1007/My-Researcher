import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { AppError } from '../errors/app-error.js';
import type { ExperimentFoundationExecutionAuthorizationV2Service } from '../services/experiment-foundation-execution-authorization-v2-service.js';

export interface ExperimentFoundationExecutionAuthorizationV2Params { authorization_id: string }
export interface ExperimentFoundationExecutionAuthorizationV2ProjectParams { implementation_project_id: string }
type UseCase = Pick<
  ExperimentFoundationExecutionAuthorizationV2Service,
  'issue' | 'revoke' | 'get' | 'listByImplementationProject' | 'checkProviderIdentity'
>;

export class ExperimentFoundationExecutionAuthorizationV2Controller {
  constructor(private readonly service: UseCase) {}

  issue = async (request: FastifyRequest<{ Body: ExperimentFoundationExecutionAuthorizationV2IssueRequest }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => {
      const result = await this.service.issue(request.body);
      return reply.status(result.replayed ? 200 : 201).send(result);
    });

  revoke = async (request: FastifyRequest<{ Params: ExperimentFoundationExecutionAuthorizationV2Params; Body: ExperimentFoundationExecutionAuthorizationV2RevokeRequest }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.service.revoke(request.params.authorization_id, request.body)));

  get = async (request: FastifyRequest<{ Params: ExperimentFoundationExecutionAuthorizationV2Params }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.service.get(request.params.authorization_id)));

  list = async (request: FastifyRequest<{ Params: ExperimentFoundationExecutionAuthorizationV2ProjectParams }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.service.listByImplementationProject(request.params.implementation_project_id)));

  providerIdentity = async (request: FastifyRequest, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.service.checkProviderIdentity()));

  private async respond(request: FastifyRequest, reply: FastifyReply, operation: () => Promise<FastifyReply>) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AppError) {
        return reply.status(error.statusCode).send({ error: { code: error.errorCode, message: error.message, details: error.details } });
      }
      request.log.error({ err: error }, 'experiment-foundation execution authorization v2 failed');
      return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected execution authorization failure.' } });
    }
  }
}
