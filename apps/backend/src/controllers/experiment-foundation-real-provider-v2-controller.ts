import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  ControlExecutionAttemptV2Request,
  ExecutionAttemptV2,
  StartRealProviderExecutionV2Request,
  StartRealProviderExecutionV2Response,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-v2-contracts';

import { AppError } from '../errors/app-error.js';
import {
  ExperimentFoundationRealProviderIntakeV2Error,
} from '../services/experiment-foundation-real-provider-intake-v2-service.js';

interface ExperimentFoundationRealProviderV2UseCase {
  previewNativeQueueReview(
    runId: string,
    request: {
      business_idempotency_key: string;
      mapping?: NonNullable<StartRealProviderExecutionV2Request['n7_deferred_review']>['mapping'];
    },
  ): Promise<Record<string, unknown>>;
  startForApi(
    runId: string,
    request: StartRealProviderExecutionV2Request,
  ): Promise<StartRealProviderExecutionV2Response>;
  cancelForApi(
    attemptId: string,
    request: ControlExecutionAttemptV2Request,
  ): Promise<ExecutionAttemptV2>;
}

type RunParams = { run_id: string };
type AttemptParams = { attempt_id: string };

export class ExperimentFoundationRealProviderV2Controller {
  constructor(private readonly service: ExperimentFoundationRealProviderV2UseCase) {}

  previewNativeQueueReview = async (
    request: FastifyRequest<{
      Params: RunParams;
      Body: {
        business_idempotency_key: string;
        mapping?: NonNullable<StartRealProviderExecutionV2Request['n7_deferred_review']>['mapping'];
      };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.previewNativeQueueReview(request.params.run_id, request.body);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  start = async (
    request: FastifyRequest<{
      Params: RunParams;
      Body: StartRealProviderExecutionV2Request;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.startForApi(request.params.run_id, request.body);
      return reply.status(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  cancel = async (
    request: FastifyRequest<{
      Params: AttemptParams;
      Body: ControlExecutionAttemptV2Request;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const attempt = await this.service.cancelForApi(request.params.attempt_id, request.body);
      return reply.status(202).send({ execution_attempt: attempt });
    } catch (error) {
      return handleError(reply, error);
    }
  };
}

function handleError(reply: FastifyReply, error: unknown) {
  const mapped = error instanceof ExperimentFoundationRealProviderIntakeV2Error
    ? mapIntakeError(error)
    : error;
  if (mapped instanceof AppError) {
    return reply.status(mapped.statusCode).send({
      error: {
        code: mapped.errorCode,
        message: mapped.message,
        details: mapped.details,
      },
    });
  }
  const request = (reply as {
    request?: { log?: { error: (details: unknown, message?: string) => void } };
  }).request;
  request?.log?.error({ err: mapped }, 'experiment-foundation real-provider request failed');
  return reply.status(500).send({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Unexpected experiment-foundation real-provider failure.',
    },
  });
}

function mapIntakeError(error: ExperimentFoundationRealProviderIntakeV2Error): AppError {
  const details = { reason_code: error.reasonCode,
    ...(error.obligationReceipts ? { obligation_receipts: error.obligationReceipts } : {}) };
  switch (error.reasonCode) {
    case 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED':
    case 'EF_V2_REAL_PROVIDER_CONTROL_DISABLED':
      return new AppError(409, 'VERSION_CONFLICT', error.message, details);
    case 'REAL_PROVIDER_TUPLE_INVALID':
      return new AppError(400, 'INVALID_PAYLOAD', error.message, details);
    default:
      return new AppError(422, 'GATE_CONSTRAINT_FAILED', error.message, details);
    case 'EXECUTION_ATTEMPT_STATE_CONFLICT':
      return new AppError(409, 'VERSION_CONFLICT', error.message, details);
  }
}
