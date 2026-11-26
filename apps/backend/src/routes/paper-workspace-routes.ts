import type { FastifyInstance } from 'fastify';
import { NATIVE_CODEX_CLAIM_DISPOSITIONS } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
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
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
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
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
          },
        },
      },
    },
    handler: controller.adoptWorkspace,
  });

  app.post('/paper-workspaces/native-codex-claims/:claimArtifactId/reconcile', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['disposition', 'rationale'],
        properties: {
          disposition: {
            type: 'string',
            enum: [...NATIVE_CODEX_CLAIM_DISPOSITIONS],
          },
          rationale: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.reconcileNativeCodexClaim,
  });

  app.post('/paper-workspaces/literature-intake/parse-import-file', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['file_path'],
        properties: {
          file_path: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.parseLiteratureImportFile,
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
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
          },
          last_active_thread_id: { type: ['string', 'null'] },
          adopted_waiting_workflow_run_id: { type: ['string', 'null'] },
          accepted_bridge_id: { type: ['string', 'null'] },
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
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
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
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
          },
          archived: { type: 'boolean' },
        },
      },
    },
    handler: controller.updateThread,
  });

  app.get('/paper-workspaces/:id/threads/:threadId/snapshot', controller.getThreadSnapshot);
  app.get('/paper-workspaces/:id/threads/:threadId/events', controller.streamThreadEvents);

  app.post('/paper-workspaces/:id/threads/:threadId/turns', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['content_markdown'],
        properties: {
          content_markdown: { type: 'string', minLength: 1 },
          provider: { type: 'string', enum: ['codex', 'claude', 'cursor'] },
          autonomy_mode: {
            type: 'string',
            enum: ['stop_at_human_gates', 'confirm_each_step', 'discuss_only', 'auto_safe'],
          },
          client_submission_id: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.startTurn,
  });

  app.post('/paper-workspaces/:id/threads/:threadId/interrupt', {
    schema: {
      body: {
        type: ['object', 'null'],
        additionalProperties: false,
        properties: {
          expected_run_id: { type: ['string', 'null'] },
          expected_submission_id: { type: ['string', 'null'] },
        },
      },
    },
    handler: controller.interruptThread,
  });

  app.get('/paper-workspaces/:id/proposals', controller.listProposals);
  app.post('/paper-workspaces/:id/proposals/:proposalId/approve', controller.approveProposal);
  app.post('/paper-workspaces/:id/proposals/:proposalId/reject', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['rationale'],
        properties: {
          rationale: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.rejectProposal,
  });

  app.get('/paper-workspaces/:id/commands', controller.listCommands);
  app.post('/paper-workspaces/:id/commands/:commandId/reconcile', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['disposition', 'rationale'],
        properties: {
          disposition: {
            type: 'string',
            enum: ['mark_completed', 'mark_failed_recoverable', 'supersede'],
          },
          rationale: { type: 'string', minLength: 1 },
          receipt_ref: { type: ['object', 'null'] },
        },
      },
    },
    handler: controller.reconcileCommand,
  });

  app.post(
    '/paper-workspaces/:id/topic-selection/n7/rematerialize-checkpoint',
    controller.rematerializeN7Checkpoint,
  );
}
