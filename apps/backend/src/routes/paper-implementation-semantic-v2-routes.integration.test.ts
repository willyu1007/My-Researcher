import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-semantic-retrieval-v2-contracts';

import { buildApp } from '../app.js';
import {
  InMemoryPaperImplementationExperimentLineageV2Repository,
} from '../repositories/in-memory-paper-implementation-experiment-lineage-v2-repository.js';
import {
  InMemoryPaperImplementationSemanticProjectionV2Repository,
} from '../repositories/in-memory-paper-implementation-semantic-projection-v2-repository.js';

test('buildApp enabled composition rebuilds and retrieves a non-empty project end to end', async () => {
  const projectId = 'project-enabled';
  const cycleId = 'cycle-enabled';
  const openClosure = {
    closed: false,
    kind: null,
    disposition: null,
    closed_at: null,
  } as const;
  const lineageRepository = new InMemoryPaperImplementationExperimentLineageV2Repository({
    projects: [projectId],
    project_cycles: [{
      implementation_project_id: projectId,
      cycles: [{
        validation_cycle_id: cycleId,
        lifecycle_status: 'admitted',
        target_ref_type: 'paper_project',
        target_ref_id: 'paper-enabled',
        target_version_id: 'version-1',
        created_at: '2026-08-03T00:00:00.000Z',
        closure: openClosure,
        branch_count: 0,
        admitted_branch_count: 0,
        total_run_count: 0,
        active_real_attempt_count: 0,
      }],
    }],
    cycle_lineages: [{
      implementation_project_id: projectId,
      validation_cycle_id: cycleId,
      lifecycle_status: 'admitted',
      target_ref_type: 'paper_project',
      target_ref_id: 'paper-enabled',
      target_version_id: 'version-1',
      created_at: '2026-08-03T00:00:00.000Z',
      closure: openClosure,
      branches: [],
    }],
  });
  const projectionRepository = new InMemoryPaperImplementationSemanticProjectionV2Repository({
    projects: [projectId],
  });
  const providerOperations: string[] = [];
  const app = buildApp({
    backgroundWorkEnabled: false,
    paperImplementationExperimentV2AdmissionEnabled: () => false,
    paperImplementationExperimentV2ExplorationAttachmentEnabled: () => false,
    paperImplementationExperimentV2CutoverCommitted: () => true,
    paperImplementationValidationCycleClosureV2Enabled: () => false,
    paperImplementationSemanticRetrievalV2Enabled: () => true,
    experimentFoundationV2WorkflowSimulationEnabled: () => false,
    experimentFoundationV2RealProviderIntakeEnabled: () => false,
    experimentFoundationV2RealProviderControlDrainEnabled: () => false,
    experimentFoundationV2ScientificValidationEnabled: () => false,
    experimentFoundationV2PromotionEnabled: () => false,
    experimentFoundationV2ExplorationSpecEnabled: () => false,
    paperImplementationExperimentLineageV2Repository: lineageRepository,
    paperImplementationSemanticProjectionV2Repository: projectionRepository,
    paperImplementationSemanticEmbeddingGateway: {
      createEmbeddings: async (request) => {
        providerOperations.push(request.executionContext.operation);
        assert.equal(request.model.providerId, 'openai');
        assert.equal(request.model.modelId, 'text-embedding-3-large');
        assert.equal(request.dimensions, PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2);
        const inputCount = Array.isArray(request.input) ? request.input.length : 1;
        const vector = Array<number>(PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2).fill(0);
        vector[0] = 1;
        return {
          vectors: Array.from({ length: inputCount }, () => [...vector]),
          raw: {},
          telemetry: {} as never,
        };
      },
    },
  });

  try {
    const rebuild = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${projectId}/semantic-index/v2/rebuild`,
    });
    assert.equal(rebuild.statusCode, 200, rebuild.body);
    assert.deepEqual(rebuild.json(), {
      schema_version: 'v1',
      implementation_project_id: projectId,
      embedding_profile: {
        profile_id: 'literature-embedding-default',
        provider: 'openai',
        model: 'text-embedding-3-large',
        dimension: PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2,
      },
      changed_count: 1,
      unchanged_count: 0,
      deleted_count: 0,
      total_count: 1,
    });

    const retrieval = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${projectId}/semantic-retrieval/v2`,
      payload: { query: 'current validation cycle', result_limit: 5 },
    });
    assert.equal(retrieval.statusCode, 200, retrieval.body);
    const body = retrieval.json();
    assert.equal(body.retrieval_mode, 'semantic');
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0].document.source.source_id, cycleId);
    assert.deepEqual(providerOperations, [
      'rebuild_project_projection',
      'embed_query',
    ]);
    assert.equal((await projectionRepository.listProjectProjection(projectId)).length, 1);
  } finally {
    await app.close();
  }
});
