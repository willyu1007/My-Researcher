import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentFoundationHfJobsTokenProviderV1 } from './experiment-foundation-hf-jobs-token-v1.js';

test('HF token resolution is lazy, cached, and follows the documented precedence', async () => {
  for (const [env, path] of [
    [{ HF_TOKEN: 'hf_env', HF_TOKEN_PATH: '/explicit', HF_HOME: '/hf' }, null],
    [{ HF_TOKEN_PATH: '/explicit', HF_HOME: '/hf' }, '/explicit'],
    [{ HF_HOME: '/hf' }, '/hf/token'],
    [{}, '/home/test/.cache/huggingface/token'],
  ] as const) {
    const reads: string[] = [];
    const provider = new ExperimentFoundationHfJobsTokenProviderV1({ env, home: () => '/home/test', readFile: async (file) => { reads.push(file); return 'hf_file\n'; } });
    assert.equal(reads.length, 0);
    assert.equal(await provider.getToken(), path ? 'hf_file' : 'hf_env');
    await provider.getToken();
    assert.deepEqual(reads, path ? [path] : []);
  }
});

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
