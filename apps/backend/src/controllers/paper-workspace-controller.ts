import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  AdoptPaperWorkspaceRequest,
  BranchPaperWorkspaceDirectionRequest,
  CreatePaperWorkspaceRequest,
  CreatePaperWorkspaceThreadRequest,
  DeletePaperWorkspaceRequest,
  UpdatePaperWorkspaceRequest,
  UpdatePaperWorkspaceThreadRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { AppError } from '../errors/app-error.js';
import type { PaperWorkspaceService } from '../services/paper-workspace-service.js';

function handleError(reply: FastifyReply, error: unknown) {
  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({
      error: {
        code: error.errorCode,
        message: error.message,
        details: error.details,
      },
    });
  }
  const req = (reply as { request?: { log?: { error: (err: unknown, msg?: string) => void } } })
    .request;
  if (req?.log?.error) {
    req.log.error(error, 'paper-workspace error');
  } else {
    console.error('[paper-workspace]', error);
  }
  return reply.status(500).send({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Unexpected paper-workspace failure.',
    },
  });
}

export class PaperWorkspaceController {
  constructor(private readonly service: PaperWorkspaceService) {}

  listWorkspaces = async (
    request: FastifyRequest<{ Querystring: { include_archived?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const includeArchived =
        request.query.include_archived === 'true' || request.query.include_archived === '1';
      const items = await this.service.listWorkspaces({ includeArchived });
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  createWorkspace = async (
    request: FastifyRequest<{ Body: CreatePaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.createWorkspace(request.body);
      return reply.status(201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  adoptWorkspace = async (
    request: FastifyRequest<{ Body: AdoptPaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.adoptWorkspace(request.body);
      return reply.status(result.adopted_existing ? 200 : 201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getWorkspace = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.getWorkspace(request.params.id);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  updateWorkspace = async (
    request: FastifyRequest<{ Params: { id: string }; Body: UpdatePaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const workspace = await this.service.updateWorkspace(request.params.id, request.body);
      return reply.status(200).send({ workspace });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  deleteWorkspace = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body?: DeletePaperWorkspaceRequest;
      Querystring?: { confirm_delete?: string };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const confirmDelete =
        request.body?.confirm_delete === true
        || request.query?.confirm_delete === 'true'
        || request.query?.confirm_delete === '1';
      const result = await this.service.deleteWorkspace(request.params.id, {
        confirm_delete: confirmDelete,
      });
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  branchNewDirection = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: BranchPaperWorkspaceDirectionRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.branchNewDirection(request.params.id, request.body);
      return reply.status(201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getProjection = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const projection = await this.service.getProjection(request.params.id);
      return reply.status(200).send(projection);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listMaterials = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.listMaterials(request.params.id);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getMaterialDiff = async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { path?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const relPath = request.query.path ?? '';
      const result = await this.service.getMaterialDiff(request.params.id, relPath);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listThreads = async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { include_archived?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const includeArchived =
        request.query.include_archived === 'true' || request.query.include_archived === '1';
      const items = await this.service.listThreads(request.params.id, { includeArchived });
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  createThread = async (
    request: FastifyRequest<{ Params: { id: string }; Body: CreatePaperWorkspaceThreadRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const thread = await this.service.createThread(request.params.id, request.body ?? {});
      return reply.status(201).send({ thread });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  updateThread = async (
    request: FastifyRequest<{
      Params: { id: string; threadId: string };
      Body: UpdatePaperWorkspaceThreadRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const thread = await this.service.updateThread(
        request.params.id,
        request.params.threadId,
        request.body,
      );
      return reply.status(200).send({ thread });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getThreadSnapshot = async (
    request: FastifyRequest<{ Params: { id: string; threadId: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const snapshot = await this.service.getThreadSnapshot(
        request.params.id,
        request.params.threadId,
      );
      return reply.status(200).send(snapshot);
    } catch (error) {
      return handleError(reply, error);
    }
  };
}
