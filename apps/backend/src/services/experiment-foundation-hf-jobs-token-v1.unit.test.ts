import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentFoundationHfJobsTokenProviderV1 } from './experiment-foundation-hf-jobs-token-v1.js';

test('unreadable or invalid HF token errors never include credential contents or file diagnostics', async () => {
  for (const invalid of [false, true]) {
    const provider = new ExperimentFoundationHfJobsTokenProviderV1({ env: { HF_TOKEN_PATH: '/secret-location' }, readFile: async () => {
      if (invalid) return 'hf_PRIVATE with spaces';
      throw new Error('hf_PRIVATE /secret-location');
    } });
    await assert.rejects(provider.getToken(), (error: unknown) => error instanceof Error
      && !error.message.includes('hf_PRIVATE') && !error.message.includes('/secret-location'));
  }
});

test('writer resolves only its explicit file and can recover after the file is restored', async () => {
  const env: NodeJS.ProcessEnv = { HF_TOKEN: 'hf_JOBS', HF_TOKEN_PATH: '/jobs' };
  const provider = new ExperimentFoundationHfJobsTokenProviderV1({
    env, writer: true, readFile: async (path) => {
      assert.equal(path, '/writer');
      return 'hf_WRITER\n';
    },
  });
  await assert.rejects(provider.getToken(), /unavailable or invalid/u);
  env.EXPERIMENT_FOUNDATION_V2_HF_JOBS_WRITER_TOKEN_PATH = '/writer';
  assert.equal(await provider.getToken(), 'hf_WRITER');
});
