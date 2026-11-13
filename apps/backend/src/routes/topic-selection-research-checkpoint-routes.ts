import type { FastifyInstance } from 'fastify';
import { Ajv } from 'ajv';
import { topicSelectionArtifactRefRecordSchema } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_RESEARCH_STAGE_VIEW_STAGES,
  topicSelectionResearchArenaAdvisoryReviewHistorySchema,
  topicSelectionResearchArenaAdvisoryReviewInputSchema,
  topicSelectionResearchArenaAdvisoryReviewResultSchema,
  topicSelectionResearchCheckpointDecisionInputSchema,
  topicSelectionResearchContinuationEnvelopeEvaluationInputSchema,
  topicSelectionResearchContinuationEnvelopeEvaluationSchema,
  topicSelectionResearchContinuationEnvelopeSchema,
  topicSelectionResearchObjectionInputSchema,
  topicSelectionResearchObjectionResolutionInputSchema,
  topicSelectionResearchStageManifestSchema,
  topicSelectionResearchStageViewSchema,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type { TopicSelectionResearchCheckpointController } from '../controllers/topic-selection-research-checkpoint-controller.js';

const stringId = { type: 'string', minLength: 1 } as const;
// Human review unions must reject extra fields rather than strip a v2/hybrid into legacy authority.
const reviewAjv = new Ajv({ strict: false, removeAdditional: false, coerceTypes: false });

function paramsSchema(properties: Record<string, typeof stringId>) {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  } as const;
}

export async function registerTopicSelectionResearchCheckpointRoutes(
  fastify: FastifyInstance,
  controller: TopicSelectionResearchCheckpointController,
): Promise<void> {
  const checkpointParams = paramsSchema({ checkpointId: stringId });
  const titleCardParams = paramsSchema({ titleCardId: stringId });

  fastify.get(
    '/topic-selection/title-cards/:titleCardId/checkpoints',
    { schema: { params: titleCardParams } },
    controller.listCheckpoints,
  );
  fastify.get(
    '/topic-selection/checkpoints/:checkpointId',
    { schema: { params: checkpointParams } },
    controller.getCheckpoint,
  );
  fastify.get(
    '/topic-selection/checkpoints/:checkpointId/packet',
    { schema: { params: checkpointParams } },
    controller.getPacket,
  );
  fastify.post(
    '/topic-selection/checkpoints/:checkpointId/decisions',
    {
      schema: { params: checkpointParams, body: topicSelectionResearchCheckpointDecisionInputSchema },
      validatorCompiler: ({ schema }) => reviewAjv.compile(schema),
    },
    controller.recordDecision,
  );
  fastify.post(
    '/topic-selection/checkpoints/:checkpointId/arena-advisory-reviews',
    {
      schema: {
        params: checkpointParams,
        body: topicSelectionResearchArenaAdvisoryReviewInputSchema,
        response: { 201: topicSelectionResearchArenaAdvisoryReviewResultSchema },
      },
    },
    controller.recordArenaAdvisoryReview,
  );
  fastify.get(
    '/topic-selection/checkpoints/:checkpointId/arena-advisory-reviews',
    {
      schema: {
        params: checkpointParams,
        response: { 200: topicSelectionResearchArenaAdvisoryReviewHistorySchema },
      },
    },
    controller.getArenaAdvisoryReviewHistory,
  );
  fastify.post(
    '/topic-selection/checkpoints/:checkpointId/objections',
    { schema: { params: checkpointParams, body: topicSelectionResearchObjectionInputSchema } },
    controller.recordObjection,
  );
  fastify.post(
    '/topic-selection/objections/:objectionId/resolutions',
    {
      schema: {
        params: paramsSchema({ objectionId: stringId }),
        body: topicSelectionResearchObjectionResolutionInputSchema,
      },
    },
    controller.resolveObjection,
  );
  fastify.get(
    '/topic-selection/title-cards/:titleCardId/research-status',
    { schema: { params: titleCardParams } },
    controller.getResearchStatus,
  );
  fastify.get(
    '/topic-selection/title-cards/:titleCardId/stage-manifest',
    {
      schema: {
        params: titleCardParams,
        response: { 200: topicSelectionResearchStageManifestSchema },
      },
    },
    controller.getStageManifest,
  );
  fastify.get(
    '/topic-selection/title-cards/:titleCardId/continuation-envelope',
    {
      schema: {
        params: titleCardParams,
        response: { 200: topicSelectionResearchContinuationEnvelopeSchema },
      },
    },
    controller.getContinuationEnvelope,
  );
  fastify.post(
    '/topic-selection/title-cards/:titleCardId/continuation-envelope/evaluations',
    {
      schema: {
        params: titleCardParams,
        body: topicSelectionResearchContinuationEnvelopeEvaluationInputSchema,
        response: { 200: topicSelectionResearchContinuationEnvelopeEvaluationSchema },
      },
    },
    controller.evaluateContinuationEnvelope,
  );
  fastify.get(
    '/topic-selection/title-cards/:titleCardId/stage-views/:stage',
    {
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['titleCardId', 'stage'],
          properties: {
            titleCardId: stringId,
            stage: { enum: [...TOPIC_SELECTION_RESEARCH_STAGE_VIEW_STAGES] },
          },
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['audience'],
          properties: { audience: { enum: ['human', 'llm'] } },
        },
        response: { 200: topicSelectionResearchStageViewSchema },
      },
    },
    controller.getStageView,
  );
  fastify.get(
    '/topic-selection/artifacts/:artifactRefId',
    {
      schema: {
        params: paramsSchema({ artifactRefId: stringId }),
        response: { 200: topicSelectionArtifactRefRecordSchema },
      },
    },
    controller.getArtifact,
  );
}
