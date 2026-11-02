import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../app.js';

function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

async function createLiterature(app: ReturnType<typeof buildApp>, suffix: string) {
  const importRes = await app.inject({
    method: 'POST',
    url: '/literature/collections/import',
    payload: {
      items: [
        {
          provider: 'manual',
          external_id: `manual-${suffix}`,
          title: `Seed Literature ${suffix}`,
          abstract: 'Seed abstract for title-card integration testing.',
          authors: ['Integration Author'],
          year: 2025,
          doi: `10.1000/${suffix.toLowerCase()}`,
          source_url: `https://example.com/${suffix.toLowerCase()}`,
        },
      ],
    },
  });
  assert.equal(importRes.statusCode, 200);
  const importBody = importRes.json() as { results: Array<{ literature_id: string }> };
  const literatureId = importBody.results[0]?.literature_id;
  assert.ok(literatureId);
  return literatureId;
}

async function createTitleCard(app: ReturnType<typeof buildApp>, suffix: string) {
  const titleCardRes = await app.inject({
    method: 'POST',
    url: '/title-cards',
    payload: {
      working_title: `Integration Title Card ${suffix}`,
      brief: 'Integration title card for full route wiring.',
    },
  });
  assert.equal(titleCardRes.statusCode, 201);
  return titleCardRes.json() as { title_card_id: string };
}

if ((process.env.TITLE_CARD_REPOSITORY ?? process.env.RESEARCH_LIFECYCLE_REPOSITORY) === 'prisma') {
  test('title-card root and evidence basket persist while legacy child reads remain available with Prisma', async () => {
    const suffix = uniqueId('title-prisma');
    const firstApp = buildApp();
    let titleCardId = '';
    let literatureId = '';

    try {
      literatureId = await createLiterature(firstApp, suffix);
      const titleCard = await createTitleCard(firstApp, suffix);
      titleCardId = titleCard.title_card_id;

      const basketRes = await firstApp.inject({
        method: 'PATCH',
        url: `/title-cards/${encodeURIComponent(titleCardId)}/evidence-basket`,
        payload: {
          add_literature_ids: [literatureId],
        },
      });
      assert.equal(basketRes.statusCode, 200);

    } finally {
      await firstApp.close();
    }

    const secondApp = buildApp();
    try {
      const cardRes = await secondApp.inject({
        method: 'GET',
        url: `/title-cards/${encodeURIComponent(titleCardId)}`,
      });
      assert.equal(cardRes.statusCode, 200);
      const card = cardRes.json() as { title_card_id: string; evidence_count: number; need_count: number };
      assert.equal(card.title_card_id, titleCardId);
      assert.equal(card.evidence_count, 1);
      assert.equal(card.need_count, 0);

      const basketRes = await secondApp.inject({
        method: 'GET',
        url: `/title-cards/${encodeURIComponent(titleCardId)}/evidence-basket`,
      });
      assert.equal(basketRes.statusCode, 200);
      const basket = basketRes.json() as { items: Array<{ literature_id: string }> };
      assert.deepEqual(basket.items.map((item) => item.literature_id), [literatureId]);

      const needsRes = await secondApp.inject({
        method: 'GET',
        url: `/title-cards/${encodeURIComponent(titleCardId)}/needs`,
      });
      assert.equal(needsRes.statusCode, 200);
      const needs = needsRes.json() as { items: Array<{ title_card_id: string }> };
      assert.equal(needs.items.length, 0);
    } finally {
      await secondApp.close();
    }
  });
}
