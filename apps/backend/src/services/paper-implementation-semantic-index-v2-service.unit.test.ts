import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2,
  type PaperImplementationSemanticDocumentV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-semantic-retrieval-v2-contracts';
import {
  canonicalizeExperimentV2Json,
  serverHashPaperImplementationSemanticDocumentV2,
  serverHashPaperImplementationSemanticSourceV2,
  serverPaperImplementationSemanticDocumentV2Id,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

import {
  InMemoryPaperImplementationSemanticProjectionV2Repository,
} from '../repositories/in-memory-paper-implementation-semantic-projection-v2-repository.js';
import {
  PaperImplementationSemanticIndexV2Service,
  type PaperImplementationSemanticEmbeddingV2Port,
} from './paper-implementation-semantic-index-v2-service.js';

const PROJECT_A = 'project-a';
const PROFILE = {
  profile_id: 'pi-semantic-test-v1',
  provider: 'deterministic-test',
  model: 'basis-vector-v1',
  dimension: PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2,
} as const;
const OPEN_CLOSURE = {
  closed: false,
  kind: null,
  disposition: null,
  closed_at: null,
} as const;

function semanticDocument(
  implementationProjectId: string,
  cycleId: string,
): PaperImplementationSemanticDocumentV2 {
  const content = {
    source_type: 'validation_cycle' as const,
    validation_cycle: {
      validation_cycle_id: cycleId,
      status: 'admitted',
      target_ref: {
        type: 'paper_project',
        id: `${cycleId}-paper`,
        version: null,
      },
      created_at: '2026-08-03T07:00:00.000Z',
      closure: OPEN_CLOSURE,
      branch_count: 0,
      admitted_branch_count: 0,
      total_run_count: 0,
      active_real_attempt_count: 0,
    },
  };
  const sourceHash = serverHashPaperImplementationSemanticSourceV2(content);
  const source = {
    source_type: content.source_type,
    source_id: cycleId,
    source_version: `content:${sourceHash}`,
    source_hash: sourceHash,
  };
  const semanticText = canonicalizeExperimentV2Json(content);
  const documentId = serverPaperImplementationSemanticDocumentV2Id({
    implementation_project_id: implementationProjectId,
    source_type: source.source_type,
    source_id: source.source_id,
  });
  return {
    schema_version: 'v1',
    document_id: documentId,
    implementation_project_id: implementationProjectId,
    source,
    semantic_text: semanticText,
    document_hash: serverHashPaperImplementationSemanticDocumentV2({
      implementation_project_id: implementationProjectId,
      source,
      semantic_text: semanticText,
      content,
    }),
    content,
  };
}

function deterministicVector(documentId: string): number[] {
  const seed = [...documentId].reduce((sum, character) => (
    (sum + character.charCodeAt(0)) % PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2
  ), 0);
  return Array.from(
    { length: PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2 },
    (_, index) => ((index + seed) % 251) + 1 + ((index % 7) * 0.001_234_567),
  );
}

function deterministicEmbeddingPort(
  calls: string[][] = [],
): PaperImplementationSemanticEmbeddingV2Port {
  return {
    async embedDocuments(input) {
      calls.push(input.documents.map((document) => document.document_id));
      return input.documents.map((document) => ({
        document_id: document.document_id,
        vector: deterministicVector(document.document_id),
      }));
    },
  };
}

test('source drift during replacement retries and leaves only the stabilized snapshot', async () => {
  const repository = new InMemoryPaperImplementationSemanticProjectionV2Repository({
    projects: [PROJECT_A],
  });
  const first = semanticDocument(PROJECT_A, 'cycle-first');
  const stable = semanticDocument(PROJECT_A, 'cycle-stable');
  const snapshots = [[first], [first], [stable], [stable], [stable], [stable]];
  let readIndex = 0;
  const service = new PaperImplementationSemanticIndexV2Service({
    documentReader: {
      async listAuthorizedDocuments() {
        const snapshot = snapshots[Math.min(readIndex, snapshots.length - 1)]!;
        readIndex += 1;
        return structuredClone(snapshot);
      },
    },
    embeddingPort: deterministicEmbeddingPort(),
    repository,
    embeddingProfile: PROFILE,
  });

  assert.deepEqual(await service.rebuildProjectProjection(PROJECT_A), {
    changed_count: 1,
    unchanged_count: 0,
    deleted_count: 1,
    total_count: 1,
  });
  const stored = await repository.listProjectProjection(PROJECT_A);
  assert.deepEqual(stored.map((document) => document.document_id), [stable.document_id]);
});
