import type { FastifyInstance } from 'fastify';
import type { PaperWorkspaceController } from '../controllers/paper-workspace-controller.js';

export async function registerPaperWorkspaceRoutes(
  app: FastifyInstance,
  controller: PaperWorkspaceController,
): Promise<void> {
  app.get('/paper-workspaces', controller.listWorkspaces);
  app.post('/paper-workspaces', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['display_title', 'workspace_dir'],
        properties: {
          display_title: { type: 'string', minLength: 1 },
          workspace_dir: { type: 'string', minLength: 1 },
          research_question: { type: 'string' },
          brief: { type: 'string' },
          literature_topic_id: { type: ['string', 'null'] },
          default_provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          default_autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'discuss_only', 'auto_safe'],
          },
          initial_thread_title: { type: 'string' },
        },
      },
    },
    handler: controller.createWorkspace,
  });

  app.post('/paper-workspaces/adopt', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['workspace_dir'],
        properties: {
          workspace_dir: { type: 'string', minLength: 1 },
          display_title: { type: 'string' },
          title_card_id: { type: ['string', 'null'] },
          accepted_bridge_id: { type: ['string', 'null'] },
          paper_project_id: { type: ['string', 'null'] },
          literature_topic_id: { type: ['string', 'null'] },
          adopted_waiting_workflow_run_id: { type: ['string', 'null'] },
          default_provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          default_autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'discuss_only', 'auto_safe'],
          },
        },
      },
    },
    handler: controller.adoptWorkspace,
  });

  app.get('/paper-workspaces/:id', controller.getWorkspace);
  app.patch('/paper-workspaces/:id', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          display_title: { type: 'string', minLength: 1 },
          shelf_status: { type: 'string', enum: ['active', 'parked'] },
          archived: { type: 'boolean' },
          default_provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          default_autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'discuss_only', 'auto_safe'],
          },
          last_active_thread_id: { type: ['string', 'null'] },
          adopted_waiting_workflow_run_id: { type: ['string', 'null'] },
        },
      },
    },
    handler: controller.updateWorkspace,
  });

  app.delete('/paper-workspaces/:id', controller.deleteWorkspace);

  app.post('/paper-workspaces/:id/branch-new-direction', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['display_title', 'workspace_dir'],
        properties: {
          display_title: { type: 'string', minLength: 1 },
          workspace_dir: { type: 'string', minLength: 1 },
          brief: { type: 'string' },
          research_question: { type: 'string' },
        },
      },
    },
    handler: controller.branchNewDirection,
  });

  app.get('/paper-workspaces/:id/projection', controller.getProjection);
  app.get('/paper-workspaces/:id/materials', controller.listMaterials);
  app.get('/paper-workspaces/:id/materials/diff', controller.getMaterialDiff);

  app.get('/paper-workspaces/:id/threads', controller.listThreads);
  app.post('/paper-workspaces/:id/threads', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1 },
          provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'discuss_only', 'auto_safe'],
          },
        },
      },
    },
    handler: controller.createThread,
  });

  app.patch('/paper-workspaces/:id/threads/:threadId', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1 },
          provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'discuss_only', 'auto_safe'],
          },
          archived: { type: 'boolean' },
        },
      },
    },
    handler: controller.updateThread,
  });

  app.get('/paper-workspaces/:id/threads/:threadId/snapshot', controller.getThreadSnapshot);
}
