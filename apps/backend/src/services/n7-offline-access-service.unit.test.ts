import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { digestN7Bytes, N7OfflineAccessService, type N7OfflineProtocol } from './n7-offline-access-service.js';

test('managed offline and confirmation reads fail before release on absent evidence, source drift and prior access', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-access-'));
  try {
    const pin = async (name: string, value: string) => {
      const path = join(dir, name);
      await writeFile(path, value);
      return { path, sha256: digestN7Bytes(value) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const data = await pin('data', 'held-out data');
    const result = await pin('result', 'held-out result');
    const evidence = {
      D2: await pin('materials', 'qualified materials'), D3: await pin('ledger', 'reviewed accounting'),
      D4: await pin('batch', 'locked sample and seed'), D5: await pin('sampling', 'locked independent split and precision'),
      D6: await pin('analysis', 'locked estimand and family'),
    };
    const protocol: N7OfflineProtocol = {
      protocol_id: 'protocol', preparation_id: 'prep', source_hash: 'current', partition_id: 'split',
      targets: { offline_measurement: [data], confirmation_data: [data], confirmation_result: [{ path: result.path }] }, evidence,
    };
    const frozenAt = '2026-11-04T10:00:00.000Z';
    let sourceHash = 'current';
    const access = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash, frozenAt }), now: () => '2026-11-04T11:00:00.000Z',
    });
    const exploration = { ...protocol, targets: { offline_measurement: [data] } };
    for (const key of ['D2', 'D3', 'D4'] as const) {
      await assert.rejects(access.read({ ...exploration, evidence: { ...evidence, [key]: undefined } },
        'offline_measurement'), /N7_EVIDENCE_MISSING/);
    }
    for (const key of ['D5', 'D6'] as const) {
      await assert.rejects(access.read({ ...protocol, evidence: { ...evidence, [key]: undefined } },
        'confirmation_data'), /N7_EVIDENCE_MISSING/);
    }
    sourceHash = 'new N7';
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_SOURCE_DRIFT/);
    sourceHash = 'current';
    await assert.rejects(access.read(protocol, 'confirmation_result'), /N7_CONFIRMATION_DATA_NOT_RELEASED/);
    await writeFile(evidence.D6.path, 'drifted');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ARTIFACT_DRIFT/);
    assert.equal(await readFile(journal, 'utf8'), '');
    await writeFile(evidence.D6.path, 'locked estimand and family');
    await writeFile(data.path, 'changed data');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ARTIFACT_DRIFT/);
    await assert.rejects(access.read(protocol, 'confirmation_result'), /N7_CONFIRMATION_DATA_NOT_RELEASED/);
    await writeFile(data.path, 'held-out data');
    await writeFile(journal, '');
    assert.deepEqual(await access.read(protocol, 'confirmation_data'), [Buffer.from('held-out data')]);
    assert.deepEqual(await access.read(protocol, 'confirmation_result'), [Buffer.from('held-out result')]);
    const history = await readFile(journal, 'utf8');
    assert.equal(history.trim().split('\n').length, 3);
    await assert.rejects(access.read({ ...protocol, protocol_id: 'revised' }, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
    const early = JSON.stringify({ partition: 'split', target: data.path, action: 'confirmation_data',
      protocol: digestN7Bytes('earlier version'), at: '2026-11-04T09:59:59.000Z' });
    await writeFile(journal, early + '\n');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
    assert.equal(await readFile(journal, 'utf8'), early + '\n');
    await writeFile(journal, '');
    assert.deepEqual(await access.read(exploration, 'offline_measurement'), [Buffer.from('held-out data')]);
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
