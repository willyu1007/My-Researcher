import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryAutoPullRepository } from '../repositories/in-memory-auto-pull-repository.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryResearchLifecycleRepository } from '../repositories/in-memory-research-lifecycle-repository.js';
import { AutoPullService } from './auto-pull-service.js';
import { LiteratureService } from './literature-service.js';

function buildService(): {
  service: AutoPullService;
  repository: InMemoryAutoPullRepository;
  literatureService: LiteratureService;
  literatureRepository: InMemoryLiteratureRepository;
} {
  const repository = new InMemoryAutoPullRepository();
  const literatureRepository = new InMemoryLiteratureRepository();
  const literatureService = new LiteratureService(
    literatureRepository,
    new InMemoryResearchLifecycleRepository(),
  );

  return {
    service: new AutoPullService(repository, literatureService),
    repository,
    literatureService,
    literatureRepository,
  };
}

const TERMINAL_RUN_STATUSES = new Set(['SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED']);

async function waitForTerminalRun(service: AutoPullService, runId: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const run = await service.getRun(runId);
    if (TERMINAL_RUN_STATUSES.has(run.status)) {
      return run;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
  throw new Error(`Timed out waiting run ${runId} to complete.`);
}

function crossrefPayload(items: Array<Record<string, unknown>>): Record<string, unknown> {
  return {
    message: {
      items,
    },
  };
}

function buildCrossrefItem(input: {
  title: string;
  doi?: string;
  year?: number;
  url?: string;
  authorFamily?: string;
  citedBy?: number;
}): Record<string, unknown> {
  const year = input.year ?? 2024;
  return {
    title: [input.title],
    DOI: input.doi,
    URL: input.url ?? (input.doi ? `https://doi.org/${input.doi}` : undefined),
    issued: {
      'date-parts': [[year]],
    },
    author: [{ given: 'Ada', family: input.authorFamily ?? 'Lovelace' }],
    'is-referenced-by-count': input.citedBy ?? 0,
  };
}

function buildArxivFeed(entries: Array<{ id: string; title: string; year: number }>): string {
  const body = entries.map((entry) => `
    <entry>
      <id>https://arxiv.org/abs/${entry.id}v1</id>
      <title>${entry.title}</title>
      <summary>summary for ${entry.title}</summary>
      <published>${entry.year}-01-01T00:00:00Z</published>
      <author><name>Ada Lovelace</name></author>
    </entry>
  `).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><feed>${body}</feed>`;
}

async function withEnv<T>(
  values: Record<string, string | undefined>,
  run: () => Promise<T>,
): Promise<T> {
  const snapshot = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    snapshot.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of snapshot.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

async function withMockedFetch<T>(
  fetchImpl: typeof fetch,
  run: () => Promise<T>,
): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('single-flight guard creates skipped run and warning alert', async () => {
  const { service, repository } = buildService();

  const rule = await service.createRule({
    scope: 'GLOBAL',
    name: 'single-flight-rule',
    sources: [{ source: 'CROSSREF', enabled: false, priority: 1 }],
    schedules: [{ frequency: 'DAILY', hour: 9, minute: 0, timezone: 'UTC' }],
  });

  const now = new Date().toISOString();
  await repository.createRun({
    id: 'RUN-EXISTING',
    ruleId: rule.rule_id,
    triggerType: 'MANUAL',
    status: 'RUNNING',
    startedAt: now,
    finishedAt: null,
    summary: {},
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  });

  const skipped = await service.triggerRuleRun(rule.rule_id, { trigger_type: 'MANUAL' });
  assert.equal(skipped.status, 'SKIPPED');
  assert.equal(skipped.error_code, 'RUN_SKIPPED_SINGLE_FLIGHT');

  const alerts = await service.listAlerts({ ruleId: rule.rule_id, acked: false });
  assert.equal(alerts.some((alert) => alert.code === 'RUN_SKIPPED_SINGLE_FLIGHT'), true);
});

test('auto-pull source pacing honors shared cooldown and records retryable rate limit', async () => {
  const repository = new InMemoryAutoPullRepository();
  const literatureRepository = new InMemoryLiteratureRepository();
  const literatureService = new LiteratureService(
    literatureRepository,
    new InMemoryResearchLifecycleRepository(),
  );
  const slept: number[] = [];
  const service = new AutoPullService(repository, literatureService, {
    sourceRuntimeStore: literatureRepository,
    acquisitionSettingsService: {
      resolveSourceThrottle: async () => ({ min_interval_ms: 1000, concurrency: 1 }),
    } as never,
    sleepMs: async (milliseconds) => {
      slept.push(milliseconds);
    },
  });
  const now = new Date().toISOString();
  await literatureRepository.upsertSourceRuntimeState({
    id: 'runtime-crossref',
    source: 'crossref',
    status: 'COOLDOWN',
    cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
    failureCount: 1,
    lastErrorCode: 'SOURCE_RATE_LIMIT',
    lastErrorMessage: 'Previous rate limit.',
    lastRequestAt: now,
    lastSuccessAt: null,
    lastFailureAt: now,
    metadata: {},
    createdAt: now,
    updatedAt: now,
  });

  await withMockedFetch((async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.startsWith('https://api.crossref.org/works')) {
      return new Response('rate limited', { status: 429 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch, async () => {
    const rule = await service.createRule({
      scope: 'GLOBAL',
      name: 'runtime-rate-limit-rule',
      sources: [{ source: 'CROSSREF', enabled: true, priority: 1 }],
      schedules: [{ frequency: 'DAILY', hour: 9, minute: 0, timezone: 'UTC' }],
    });

    const queued = await service.triggerRuleRun(rule.rule_id, { trigger_type: 'MANUAL' });
    const run = await waitForTerminalRun(service, queued.run_id);
    const runtime = await literatureRepository.findSourceRuntimeState('crossref');
    const meta = run.source_attempts?.[0]?.meta as Record<string, unknown>;
    const sourceRuntime = meta.source_runtime as Record<string, unknown>;

    assert.equal(run.status, 'FAILED');
    assert.equal(run.source_attempts?.[0]?.error_code, 'SOURCE_RATE_LIMIT');
    assert.equal(slept.length > 0, true);
    assert.equal(runtime?.status, 'COOLDOWN');
    assert.equal(runtime?.failureCount, 2);
    assert.equal(runtime?.lastErrorCode, 'SOURCE_RATE_LIMIT');
    assert.equal(sourceRuntime.status, 'COOLDOWN');
  });
});

test('global top-k is applied after cross-source dedup and ranking', async () => {
  const { service, repository } = buildService();

  await withEnv({
    AUTO_PULL_LLM_SCORER_URL: 'https://mock-llm.local/score',
    AUTO_PULL_LLM_SCORER_MODEL: 'mock-quality-model',
  }, async () => {
    const scoreMap: Record<string, number> = {
      'Crossref A': 96,
      'Crossref B': 72,
      'arXiv A': 95,
      'arXiv B': 71,
    };

    await withMockedFetch((async (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      const url = String(input);
      if (url.startsWith('https://api.crossref.org/works')) {
        const requestUrl = new URL(url);
        const rows = Number.parseInt(requestUrl.searchParams.get('rows') ?? '20', 10);
        const items = [
          buildCrossrefItem({ title: 'Crossref A', doi: '10.1000/global-topk-crossref-a', year: 2025 }),
          buildCrossrefItem({ title: 'Crossref B', doi: '10.1000/global-topk-crossref-b', year: 2024 }),
          buildCrossrefItem({ title: 'Crossref C', doi: '10.1000/global-topk-crossref-c', year: 2023 }),
        ].slice(0, rows);
        return new Response(JSON.stringify(crossrefPayload(items)), { status: 200 });
      }
      if (url.startsWith('https://export.arxiv.org/api/query')) {
        const requestUrl = new URL(url);
        const maxResults = Number.parseInt(requestUrl.searchParams.get('max_results') ?? '20', 10);
        const entries = [
          { id: '2501.00001', title: 'arXiv A', year: 2025 },
          { id: '2501.00002', title: 'arXiv B', year: 2024 },
          { id: '2501.00003', title: 'arXiv C', year: 2023 },
        ].slice(0, maxResults);
        return new Response(buildArxivFeed(entries), { status: 200 });
      }
      if (url === 'https://mock-llm.local/score') {
        const payload = init?.body && typeof init.body === 'string'
          ? (JSON.parse(init.body) as { input?: { title?: string } })
          : {};
        const title = payload.input?.title ?? '';
        const score = scoreMap[title] ?? 70;
        return new Response(JSON.stringify({ quality_score: score }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch, async () => {
      const rule = await service.createRule({
        scope: 'GLOBAL',
        name: 'global-topk-after-dedup',
        query_spec: {
          max_results_per_source: 2,
        },
        quality_spec: { min_quality_score: 60 },
        sources: [
          { source: 'CROSSREF', enabled: true, priority: 1, config: { sort_mode: 'llm_score' } },
          { source: 'ARXIV', enabled: true, priority: 2, config: { sort_mode: 'llm_score' } },
        ],
        schedules: [{ frequency: 'DAILY', hour: 9, minute: 0, timezone: 'UTC' }],
      });

      const now = new Date().toISOString();
      await repository.upsertCursor({
        id: 'CURSOR-GLOBAL-TOPK-CROSSREF',
        ruleId: rule.rule_id,
        source: 'CROSSREF',
        cursorValue: now,
        cursorAt: now,
      });
      await repository.upsertCursor({
        id: 'CURSOR-GLOBAL-TOPK-ARXIV',
        ruleId: rule.rule_id,
        source: 'ARXIV',
        cursorValue: now,
        cursorAt: now,
      });

      const queued = await service.triggerRuleRun(rule.rule_id, { trigger_type: 'MANUAL' });
      const run = await waitForTerminalRun(service, queued.run_id);
      const summary = (run.summary ?? {}) as Record<string, unknown>;
      assert.equal(summary.initial_pull, false);
      assert.equal(summary.effective_limit, 2);
      assert.equal(summary.selected_topk_count, 2);
      assert.equal(run.summary.imported_count, 2);
      assert.equal(run.source_attempts?.length, 2);
      const importedCounts = (run.source_attempts ?? []).map((attempt) => attempt.imported_count).sort((a, b) => a - b);
      assert.deepEqual(importedCounts, [1, 1]);
      assert.equal(run.suggestions?.length, 2);
      assert.equal(run.suggestions?.[0]?.score, 96);
      assert.equal(run.suggestions?.[1]?.score, 95);
    });
  });
});
