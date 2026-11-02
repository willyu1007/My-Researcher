import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryResearchLifecycleRepository } from '../repositories/in-memory-research-lifecycle-repository.js';
import { LiteratureService } from './literature-service.js';

const tempDirs = new Set<string>();

after(async () => {
  await Promise.all([...tempDirs].map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

test('import deduplicates by DOI across providers', async () => {
  const repository = new InMemoryLiteratureRepository();
  const literatureService = new LiteratureService(
    repository,
    new InMemoryResearchLifecycleRepository(),
  );

  const first = await literatureService.collectionImport({
    items: [
      {
        provider: 'crossref',
        external_id: '10.1000/xyz123',
        title: 'Test Paper',
        authors: ['Alice', 'Bob'],
        year: 2024,
        doi: '10.1000/xyz123',
        source_url: 'https://doi.org/10.1000/xyz123',
      },
    ],
  });

  const second = await literatureService.collectionImport({
    items: [
      {
        provider: 'arxiv',
        external_id: '2401.12345',
        title: 'Test Paper',
        authors: ['Alice', 'Bob'],
        year: 2024,
        doi: 'https://doi.org/10.1000/xyz123',
        arxiv_id: '2401.12345v2',
        source_url: 'https://arxiv.org/abs/2401.12345',
      },
    ],
  });

  assert.equal(first.results.length, 1);
  assert.equal(first.results[0]?.is_new, true);
  assert.equal(second.results.length, 1);
  assert.equal(second.results[0]?.is_new, false);
  assert.equal(second.results[0]?.matched_by, 'doi');
  assert.equal(second.results[0]?.literature_id, first.results[0]?.literature_id);

  const literatureId = first.results[0]?.literature_id;
  assert.ok(literatureId);
  const runs = await repository.listPipelineRunsByLiteratureId(literatureId);
  assert.equal(runs.length, 0);
});

test('metadata update rejects duplicate dedup keys', async () => {
  const literatureService = new LiteratureService(
    new InMemoryLiteratureRepository(),
    new InMemoryResearchLifecycleRepository(),
  );

  const imported = await literatureService.collectionImport({
    items: [
      {
        provider: 'manual',
        external_id: 'dup-1',
        title: 'Conflict A',
        authors: ['Author A'],
        year: 2024,
        doi: '10.1000/conflict-a',
        source_url: 'https://example.com/conflict-a',
      },
      {
        provider: 'manual',
        external_id: 'dup-2',
        title: 'Conflict B',
        authors: ['Author B'],
        year: 2023,
        doi: '10.1000/conflict-b',
        source_url: 'https://example.com/conflict-b',
      },
    ],
  });

  const targetId = imported.results[1]?.literature_id;
  assert.ok(targetId);

  await assert.rejects(
    literatureService.updateLiteratureMetadata(targetId, {
      doi: '10.1000/conflict-a',
    }),
    /already exists/,
  );
});

test('content asset registration rejects mismatched checksum for readable local path', async () => {
  const repository = new InMemoryLiteratureRepository();
  const literatureService = new LiteratureService(repository, new InMemoryResearchLifecycleRepository());
  const imported = await literatureService.collectionImport({
    items: [
      {
        provider: 'manual',
        external_id: 'asset-checksum-mismatch',
        title: 'Asset Checksum Mismatch',
        authors: ['Ada Lovelace'],
        year: 2025,
        source_url: 'https://example.com/asset-checksum-mismatch',
      },
    ],
  });
  const literatureId = imported.results[0]?.literature_id;
  assert.ok(literatureId);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pea-lit-service-asset-'));
  tempDirs.add(dir);
  const fulltextPath = path.join(dir, 'checksum.md');
  await fs.writeFile(fulltextPath, '# Abstract\n\nChecksum source.', 'utf8');

  await assert.rejects(
    literatureService.registerContentAsset(literatureId, {
      local_path: fulltextPath,
      checksum: 'not-the-real-checksum',
      byte_size: 1,
    }),
    /checksum does not match/,
  );
});
