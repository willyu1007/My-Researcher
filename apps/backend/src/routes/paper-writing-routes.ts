import type { FastifyInstance } from 'fastify';
import {
  PAPER_WRITING_REVIEWER_ROLES,
  PAPER_WRITING_VENUE_IDS,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import { KNOWLEDGE_QUERY_SECTIONS } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import type { PaperWritingController } from '../controllers/paper-writing-controller.js';

const projectIdPattern = '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$';

export async function registerPaperWritingRoutes(
  app: FastifyInstance,
  controller: PaperWritingController,
): Promise<void> {
  app.get('/paper-writing/preflight', controller.preflight);

  app.get('/paper-writing/projects', {
    schema: {
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          paper_workspace_id: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.listProjects,
  });

  app.get('/paper-writing/projects/:projectId', controller.getProjectDetail);

  app.post('/paper-writing/projects/compile-upstream', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['project_id', 'workspace_root', 'manuscript_entry_tex'],
        properties: {
          project_id: { type: 'string', pattern: projectIdPattern },
          paper_workspace_id: { type: 'string', minLength: 1 },
          snapshot: { type: 'object', additionalProperties: true },
          title: { type: 'string', minLength: 1 },
          venue_id: { type: 'string', enum: [...PAPER_WRITING_VENUE_IDS] },
          workspace_root: { type: 'string', minLength: 1 },
          manuscript_entry_tex: { type: 'string', minLength: 1 },
          proof_note_tex: { type: ['string', 'null'] },
          supplement_root: { type: ['string', 'null'] },
          forbidden_identity_terms: { type: 'array', items: { type: 'string', minLength: 1 } },
          repro_command: { type: ['string', 'null'] },
          max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
          write_bibtex_rel_path: { type: ['string', 'null'] },
        },
      },
    },
    handler: controller.compileUpstream,
  });

  app.post('/paper-writing/projects/import-local', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['project_id', 'workspace_root', 'manuscript_entry_tex'],
        properties: {
          project_id: { type: 'string', pattern: projectIdPattern },
          paper_workspace_id: { type: ['string', 'null'] },
          title: { type: 'string', minLength: 1 },
          venue_id: { type: 'string', enum: [...PAPER_WRITING_VENUE_IDS] },
          workspace_root: { type: 'string', minLength: 1 },
          manuscript_entry_tex: { type: 'string', minLength: 1 },
          proof_note_tex: { type: ['string', 'null'] },
          supplement_root: { type: ['string', 'null'] },
          forbidden_identity_terms: { type: 'array', items: { type: 'string', minLength: 1 } },
          repro_command: { type: ['string', 'null'] },
          max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
        },
      },
    },
    handler: controller.importLocal,
  });

  app.get('/paper-writing/projects/:projectId/knowledge', controller.getKnowledgeBundle);

  app.post('/paper-writing/projects/:projectId/knowledge/query', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['section'],
        properties: {
          section: { type: 'string', enum: [...KNOWLEDGE_QUERY_SECTIONS] },
          query: { type: 'string' },
          exact_id: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    },
    handler: controller.queryKnowledge,
  });

  app.post('/paper-writing/projects/:projectId/gates', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          render_pages: { type: 'boolean' },
        },
      },
    },
    handler: controller.runGates,
  });

  app.post('/paper-writing/projects/:projectId/review', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          mode: { type: 'string', enum: ['live', 'mocked'] },
          review_only: { type: 'boolean' },
          max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
          render_pages: { type: 'boolean' },
          panel_roles: {
            type: 'array',
            items: { type: 'string', enum: [...PAPER_WRITING_REVIEWER_ROLES] },
          },
          timeout_ms: { type: 'integer', minimum: 5000, maximum: 900000 },
        },
      },
    },
    handler: controller.runReview,
  });

  app.get('/paper-writing/projects/:projectId/rounds', controller.listRounds);
  app.get(
    '/paper-writing/projects/:projectId/rounds/:roundIndex/traces/:artifactName',
    controller.getTraceArtifact,
  );

  app.get('/paper-writing/projects/:projectId/escalation', controller.getEscalation);

  app.post('/paper-writing/projects/:projectId/escalation/resolve', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['resolution_action', 'resolution_note'],
        properties: {
          resolution_action: { type: 'string', minLength: 1 },
          resolution_note: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: controller.resolveEscalation,
  });

  app.post('/paper-writing/projects/:projectId/export-package', controller.exportSubmissionPackage);
}
