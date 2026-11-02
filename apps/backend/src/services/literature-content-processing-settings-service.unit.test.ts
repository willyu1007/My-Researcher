import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryApplicationSettingsRepository } from '../repositories/in-memory-application-settings-repository.js';
import {
  LiteratureContentProcessingSettingsService,
} from './literature-content-processing-settings-service.js';

test('literature content-processing settings preserve, replace, and clear secrets without echoing them', async () => {
  const service = new LiteratureContentProcessingSettingsService(new InMemoryApplicationSettingsRepository());

  const saved = await service.updateSettings({
    providers: [{ provider: 'openai', api_key: 'sk-test-secret' }],
  });
  assert.equal(saved.providers[0]?.api_key_set, true);
  assert.equal('api_key' in (saved.providers[0] ?? {}), false);
  const firstKeyUpdatedAt = saved.providers[0]?.api_key_last_updated_at;
  assert.equal(typeof firstKeyUpdatedAt, 'string');

  const preserved = await service.updateSettings({
    storage_roots: {
      raw_files: '/tmp/literature/raw',
      indexes: '/tmp/literature/indexes',
    },
    fulltext_parser: {
      grobid: {
        endpoint_url: 'http://localhost:8070/',
      },
    },
  });
  assert.equal(preserved.providers[0]?.api_key_set, true);
  assert.equal(preserved.providers[0]?.api_key_last_updated_at, firstKeyUpdatedAt);
  const config = await service.resolveOpenAIEmbeddingConfig();
  assert.equal(config?.apiKey, 'sk-test-secret');
  const extractionConfig = await service.resolveOpenAIExtractionConfig();
  assert.equal(extractionConfig?.apiKey, 'sk-test-secret');
  assert.equal(extractionConfig?.provider, 'openai');
  assert.equal(extractionConfig?.model, 'gpt-6.1-sol');
  assert.equal(extractionConfig?.runtime.preferred_key_content_method, 'codex_curated');
  assert.equal(extractionConfig?.runtime.section_concurrency, 3);
  assert.equal(await service.resolvePreferredKeyContentMethod(), 'codex_curated');
  assert.equal(preserved.fulltext_parser.grobid.endpoint_url, 'http://localhost:8070');
  assert.equal(preserved.effective_storage_roots.raw_files, '/tmp/literature/raw');
  assert.equal(await service.resolveStorageRoot('indexes'), '/tmp/literature/indexes');

  const replaced = await service.updateSettings({
    providers: [{ provider: 'openai', api_key: 'sk-test-replaced' }],
    embedding: {
      active_profile_id: 'economy',
    },
    extraction: {
      active_profile_id: 'high_accuracy',
      runtime: {
        preferred_key_content_method: 'codex_curated',
        section_concurrency: 2,
        request_timeout_ms: 90_000,
        max_retries: 0,
        prompt_profile_id: 'custom_key_content_v1',
        diagnostic_policy: 'raw',
      },
    },
  });
  assert.equal(replaced.embedding.active_profile_id, 'economy');
  assert.equal(replaced.extraction.active_profile_id, 'high_accuracy');
  assert.equal(replaced.extraction.runtime.preferred_key_content_method, 'codex_curated');
  assert.equal(replaced.extraction.runtime.section_concurrency, 2);
  assert.equal(replaced.extraction.runtime.request_timeout_ms, 90_000);
  assert.equal(replaced.extraction.runtime.max_retries, 0);
  assert.equal(replaced.extraction.runtime.prompt_profile_id, 'custom_key_content_v1');
  assert.equal(replaced.extraction.runtime.diagnostic_policy, 'raw');
  assert.notEqual(replaced.providers[0]?.api_key_last_updated_at, null);
  assert.equal((await service.resolveOpenAIEmbeddingConfig())?.apiKey, 'sk-test-replaced');
  assert.equal((await service.resolveOpenAIExtractionConfig())?.model, 'gpt-6.1-sol');
  assert.equal(await service.resolvePreferredKeyContentMethod(), 'codex_curated');

  const cleared = await service.updateSettings({
    providers: [{ provider: 'openai', api_key: null }],
  });
  assert.equal(cleared.providers[0]?.api_key_set, false);
  assert.equal(cleared.providers[0]?.api_key_last_updated_at, null);
  assert.equal(await service.resolveOpenAIEmbeddingConfig(), null);
  assert.equal(await service.resolveOpenAIExtractionConfig(), null);
});
