import type { HfJobsCreateJobPayloadV1, HfJobsStageV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import { canonicalizeExperimentV2Json } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

interface StoredJob extends HfJobsCreateJobPayloadV1 {
  id: string;
  stage: HfJobsStageV1;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
}

/** In-process HF HTTP boundary; no credentials or network are used by these lanes. */
export class HfJobsHttpFake {
  createCount = 0;
  stopCount = 0;
  listCount = 0;
  tokenReads = 0;
  loseCreateResponse = false;
  writerAvailable = true;
  visibleAfterListCount = 0;
  failGetJobBodies = 0;
  initialStatus: HfJobsStageV1 = 'SCHEDULING';
  readonly jobs = new Map<string, StoredJob>();
  readonly tokenProvider = { getToken: async () => { this.tokenReads += 1; return 'hf_TEST_ONLY'; } };

  readonly writerTokenProvider = { getToken: async () => {
    if (!this.writerAvailable) throw new Error('hf_TEST_WRITER unavailable');
    return 'hf_TEST_WRITER';
  } };

  readonly fetch: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname;
    const jobsRequest = path.startsWith('/api/jobs/') || path === '/api/whoami-v2';
    const expected = jobsRequest ? 'hf_TEST_ONLY' : 'hf_TEST_WRITER';
    if (new Headers(init?.headers).get('Authorization') !== `Bearer ${expected}`) {
      return new Response(null, { status: 403 });
    }
    if (path === '/api/datasets/owner/results') return Response.json({ private: true });
    if (path === '/api/whoami-v2') return Response.json({ name: 'owner' });
    if (path.endsWith('/cancel')) {
      this.stopCount += 1;
      const job = this.jobs.get(path.split('/').at(-2)!);
      if (job) job.stage = 'CANCELED';
      return new Response(null, { status: 204 });
    }
    if (path === '/api/jobs/owner' && init?.method === 'POST') {
      const request = JSON.parse(String(init.body)) as HfJobsCreateJobPayloadV1;
      if (request.secrets.HF_TOKEN as string !== 'hf_TEST_WRITER') return new Response(null, { status: 403 });
      const id = `job-${++this.createCount}`;
      const job = { ...request, id, stage: this.initialStatus };
      this.jobs.set(id, job);
      if (this.loseCreateResponse) throw new Error('accepted response lost');
      return Response.json(this.wire(job));
    }
    if (path === '/api/jobs/owner') {
      this.listCount += 1;
      return Response.json(this.listCount > this.visibleAfterListCount ? [...this.jobs.values()].map((job) => this.wire(job)) : []);
    }
    if (path.startsWith('/api/jobs/owner/')) {
      if (this.failGetJobBodies-- > 0) return new Response(null, { status: 500 });
      const job = this.jobs.get(path.split('/').at(-1)!);
      return job ? Response.json(this.wire(job)) : new Response(null, { status: 404 });
    }
    if (path.endsWith('/paths-info/main')) return Response.json([{
      path: new URLSearchParams(String(init?.body)).get('paths'), lastCommit: { id: 'c'.repeat(40) },
    }]);
    const job = [...this.jobs.values()].find((item) => path.endsWith(item.environment.EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO!));
    if (!job) throw new Error(`Unexpected HF fake request: ${path}`);
    const binding: unknown = JSON.parse(job.environment.EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON!);
    return new Response(canonicalizeExperimentV2Json({ ...(binding as Record<string, unknown>), outputs: { diagnostic_only: true } }));
  };

  succeedAll() { for (const job of this.jobs.values()) job.stage = 'COMPLETED'; }

  private wire(job: StoredJob) {
    const { attempts, ...info } = job;
    return { ...info, retry: attempts - 1, status: { stage: job.stage } };
  }
}
