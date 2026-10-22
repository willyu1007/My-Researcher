import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';

export interface HfJobsTokenProviderV1 { getToken(): Promise<string> }

/** Resolve only on first use after admission. No credential is included in a diagnostic. */
export class ExperimentFoundationHfJobsTokenProviderV1 implements HfJobsTokenProviderV1 {
  private token: Promise<string> | undefined;
  constructor(private readonly options: {
    env?: NodeJS.ProcessEnv;
    home?: () => string;
    readFile?: (path: string) => Promise<string>;
  } = {}) {}

  getToken(): Promise<string> {
    this.token ??= this.resolve().catch(() => {
      this.token = undefined;
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_PAYLOAD_INVALID', false,
        'HF token is unavailable or invalid.');
    });
    return this.token;
  }

  private async resolve(): Promise<string> {
    const env = this.options.env ?? process.env;
    const file = env.HF_TOKEN_PATH || (env.HF_HOME
      ? join(env.HF_HOME, 'token') : join((this.options.home ?? homedir)(), '.cache', 'huggingface', 'token'));
    const token = (env.HF_TOKEN || await (this.options.readFile ?? ((path) => readFile(path, 'utf8')))(file)).trim();
    if (!token || /\s/u.test(token)) throw new Error('Invalid credential.');
    return token;
  }
}
