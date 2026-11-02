import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import test, { after } from 'node:test';
import { buildApp } from '../app.js';

const tempDirs = new Set<string>();

after(async () => {
  await Promise.all([...tempDirs].map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function mockPublicDnsLookup(): () => void {
  const previousLookup = dns.lookup;
  (dns as unknown as { lookup: typeof dns.lookup }).lookup = (async () => [
    { address: '93.184.216.34', family: 4 },
  ]) as unknown as typeof dns.lookup;
  return () => {
    (dns as unknown as { lookup: typeof dns.lookup }).lookup = previousLookup;
  };
}

test('literature content-processing settings routes redact provider API keys', async () => {
  const app = buildApp();

  const initialRes = await app.inject({
    method: 'GET',
    url: '/settings/literature-content-processing',
  });
  assert.equal(initialRes.statusCode, 200);
  const initialBody = initialRes.json();
  assert.equal(initialBody.providers[0]?.provider, 'openai');
  assert.equal(initialBody.providers[0]?.api_key_set, false);
  assert.equal(initialBody.embedding.profiles[0]?.model, 'text-embedding-3-large');
  assert.equal(initialBody.extraction.profiles[0]?.model, 'gpt-6.1-sol');
  assert.equal(initialBody.extraction.runtime.preferred_key_content_method, 'codex_curated');
  assert.equal(initialBody.fulltext_parser.grobid.endpoint_url, 'http://localhost:8070');
  assert.equal(typeof initialBody.effective_storage_roots.normalized_text, 'string');

  const patchRes = await app.inject({
    method: 'PATCH',
    url: '/settings/literature-content-processing',
    payload: {
      providers: [{ provider: 'openai', api_key: 'sk-route-secret' }],
      embedding: {
        active_profile_id: 'economy',
      },
      extraction: {
        active_profile_id: 'high_accuracy',
        runtime: {
          preferred_key_content_method: 'codex_curated',
        },
      },
      storage_roots: {
        raw_files: '/tmp/literature/raw',
        normalized_text: '/tmp/literature/normalized',
        artifacts_cache: '/tmp/literature/artifacts',
        indexes: '/tmp/literature/indexes',
        exports: '/tmp/literature/exports',
      },
      fulltext_parser: {
        grobid: {
          endpoint_url: 'http://grobid.test',
        },
      },
    },
  });
  assert.equal(patchRes.statusCode, 200);
  const patchBodyText = patchRes.body;
  assert.equal(patchBodyText.includes('sk-route-secret'), false);
  const patchBody = patchRes.json();
  assert.equal(patchBody.providers[0]?.api_key_set, true);
  assert.equal(patchBody.embedding.active_profile_id, 'economy');
  assert.equal(patchBody.extraction.active_profile_id, 'high_accuracy');
  assert.equal(patchBody.extraction.runtime.preferred_key_content_method, 'codex_curated');
  assert.equal(patchBody.storage_roots.indexes, '/tmp/literature/indexes');
  assert.equal(patchBody.effective_storage_roots.indexes, '/tmp/literature/indexes');
  assert.equal(patchBody.fulltext_parser.grobid.endpoint_url, 'http://grobid.test');

  const getRes = await app.inject({
    method: 'GET',
    url: '/settings/literature-content-processing',
  });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.body.includes('sk-route-secret'), false);
  assert.equal(getRes.json().providers[0]?.api_key_set, true);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.endsWith('/api/health')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/api/version')) {
      return new Response('0.8.0', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const healthRes = await app.inject({
      method: 'GET',
      url: '/settings/literature-content-processing/fulltext-parser/health',
    });
    assert.equal(healthRes.statusCode, 200);
    assert.equal(healthRes.json().provider, 'grobid');
    assert.equal(healthRes.json().status, 'ready');
    assert.equal(healthRes.json().endpoint_url, 'http://grobid.test');
  } finally {
    globalThis.fetch = previousFetch;
  }

  await app.close();
});

test('literature content asset download route blocks redirects to localhost before following them', async () => {
  const app = buildApp();
  const importedRes = await app.inject({
    method: 'POST',
    url: '/literature/collections/import',
    payload: {
      items: [{
        provider: 'manual',
        external_id: 'download-redirect-localhost',
        title: 'Download Redirect Localhost Rejected',
        abstract: 'Redirect security test.',
        authors: ['Security Author'],
        year: 2026,
        source_url: 'https://example.com/download-redirect-localhost',
        rights_class: 'OA',
      }],
    },
  });
  assert.equal(importedRes.statusCode, 200);
  const literatureId = importedRes.json().results[0]?.literature_id;
  assert.equal(typeof literatureId, 'string');

  const previousFetch = globalThis.fetch;
  const restoreDnsLookup = mockPublicDnsLookup();
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(null, {
      status: 302,
      headers: {
        Location: 'http://localhost:8070/private.pdf',
      },
    });
  }) as typeof fetch;
  try {
    const res = await app.inject({
      method: 'POST',
      url: `/literature/${encodeURIComponent(literatureId)}/content-assets/download`,
      payload: {
        source_url: 'https://example.com/redirect-to-localhost.pdf',
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = previousFetch;
    restoreDnsLookup();
    await app.close();
  }
});
