import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  PaperImplementationSemanticDocumentV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-semantic-retrieval-v2-contracts';

import type {
  PaperImplementationSemanticProjectionV2Repository,
} from '../repositories/paper-implementation-semantic-projection-v2.repository.js';
import { PaperImplementationSemanticEmbeddingV2Adapter } from './paper-implementation-semantic-embedding-v2-adapter.js';
import {
  PaperImplementationSemanticV2Service,
  PaperImplementationSemanticV2ServiceError,
} from './paper-implementation-semantic-v2-service.js';

const TEST_DOCUMENT: PaperImplementationSemanticDocumentV2 = {
  schema_version: 'v1',
  document_id: 'document-1',
  implementation_project_id: 'project-1',
  source: {
    source_type: 'validation_cycle',
    source_id: 'cycle-1',
    source_version: 'content:source-1',
    source_hash: `sha256:${'1'.repeat(64)}`,
  },
  semantic_text: 'semantic input',
  document_hash: `sha256:${'2'.repeat(64)}`,
  content: {
    source_type: 'validation_cycle',
    validation_cycle: {
      validation_cycle_id: 'cycle-1',
      status: 'admitted',
      target_ref: { type: 'paper_project', id: 'paper-1', version: null },
      created_at: '2026-08-03T00:00:00.000Z',
      closure: { closed: false, kind: null, disposition: null, closed_at: null },
      branch_count: 0,
      admitted_branch_count: 0,
      total_run_count: 0,
      active_real_attempt_count: 0,
    },
  },
};

function controlledService(input: {
  createEmbeddings: ConstructorParameters<typeof PaperImplementationSemanticEmbeddingV2Adapter>[0]['gateway']['createEmbeddings'];
  rebuildTimeoutMs?: number;
  counters: { candidateReads: number; replacements: number };
}): PaperImplementationSemanticV2Service {
  const projectionRepository: PaperImplementationSemanticProjectionV2Repository = {
    listProjectProjection: async () => [],
    replaceProjectProjection: async (request) => {
      input.counters.replacements += 1;
      return {
        changed_count: request.documents.length,
        unchanged_count: 0,
        deleted_count: 0,
        total_count: request.documents.length,
      };
    },
    searchProjectProjection: async () => ({ coverage: [], hits: [] }),
  };
  return new PaperImplementationSemanticV2Service({
    enabled: () => true,
    rebuildTimeoutMs: input.rebuildTimeoutMs,
    embeddingProfileResolver: async () => ({
      profileId: 'default',
      provider: 'openai',
      model: 'text-embedding-3-large',
      dimensions: null,
    }),
    candidateReader: {
      listAuthorizedDocuments: async () => {
        input.counters.candidateReads += 1;
        return [structuredClone(TEST_DOCUMENT)];
      },
      prepareAuthorizedRankingInput: async (implementationProjectId, query) => ({
        schema_version: 'v1',
        implementation_project_id: implementationProjectId,
        query,
        candidates: [],
      }),
    },
    embeddingAdapter: new PaperImplementationSemanticEmbeddingV2Adapter({
      gateway: { createEmbeddings: input.createEmbeddings },
    }),
    projectionRepository,
  });
}

test('last caller cancellation aborts provider work and prevents replacement', async () => {
  const counters = { candidateReads: 0, replacements: 0 };
  const caller = new AbortController();
  let providerStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { providerStarted = resolve; });
  const service = controlledService({
    counters,
    createEmbeddings: async (request) => {
      providerStarted?.();
      return new Promise((_, reject) => {
        const rejectWithAbort = () => reject(request.signal?.reason ?? new Error('aborted'));
        request.signal?.addEventListener('abort', rejectWithAbort, { once: true });
        if (request.signal?.aborted) rejectWithAbort();
      });
    },
  });

  const rebuild = service.rebuildProjectProjection('project-1', caller.signal);
  await started;
  caller.abort();
  await assert.rejects(
    rebuild,
    (error: unknown) => error instanceof PaperImplementationSemanticV2ServiceError
      && error.reasonCode === 'SEMANTIC_REBUILD_CANCELLED',
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(counters.replacements, 0);
});
