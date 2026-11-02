import assert from 'node:assert/strict';
import test from 'node:test';

import { PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2 } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-semantic-retrieval-v2-contracts';

import { PaperImplementationSemanticEmbeddingV2Adapter } from './paper-implementation-semantic-embedding-v2-adapter.js';

const PROFILE = {
  profile_id: 'literature-embedding-default',
  provider: 'openai',
  model: 'text-embedding-3-large',
  dimension: PAPER_IMPLEMENTATION_SEMANTIC_VECTOR_DIMENSION_V2,
};

test('semantic query embedding forwards cancellation and disables provider retries', async () => {
  const controller = new AbortController();
  let receivedSignal: AbortSignal | undefined;
  let maxRetries: number | undefined;
  const adapter = new PaperImplementationSemanticEmbeddingV2Adapter({
    gateway: {
      createEmbeddings: async (request) => {
        receivedSignal = request.signal;
        maxRetries = request.policy?.maxRetries;
        return {
          vectors: [[1]],
          raw: {},
          telemetry: {} as never,
        };
      },
    },
  });
  await adapter.embedQuery({ profile: PROFILE, query: 'query', signal: controller.signal });
  assert.equal(receivedSignal, controller.signal);
  assert.equal(maxRetries, 0);
});
