import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import type { HfJobsTokenProviderV1 } from './experiment-foundation-hf-jobs-token-v1.js';

export interface HfJobsHttpOptionsV1 {
  fetch: typeof fetch;
  baseUrl?: string;
  tokenProvider: HfJobsTokenProviderV1;
}

/** A no-retry HTTP boundary with fixed, credential-free errors and bounded bodies. */
export class HfJobsHttpV1 {
  readonly baseUrl: URL;
  constructor(private readonly options: HfJobsHttpOptionsV1) {
    this.baseUrl = new URL(options.baseUrl ?? 'https://huggingface.co');
    if (this.baseUrl.username || this.baseUrl.password || this.baseUrl.pathname !== '/') {
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_PAYLOAD_INVALID', false, 'Invalid HF API origin.');
    }
  }

  async request(path: string, options: { method?: 'POST'; body?: unknown; form?: URLSearchParams; writerSecret?: string; resultRead?: boolean; allowNotFound?: boolean } = {}): Promise<Response> {
    let token: string;
    try { token = await this.options.tokenProvider.getToken(); }
    catch { throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_PAYLOAD_INVALID', false, 'HF token is unavailable.'); }
    let response: Response;
    try {
      response = await this.options.fetch(new URL(path, this.baseUrl), {
        method: options.method ?? 'GET', headers: { Authorization: `Bearer ${token}`, ...(options.form ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : options.body ? { 'Content-Type': 'application/json' } : {}) },
        ...(options.form ? { body: options.form } : options.body ? { body: JSON.stringify(options.writerSecret
          ? { ...asObject(options.body), secrets: { HF_TOKEN: options.writerSecret } } : options.body) } : {}),
        redirect: options.resultRead ? 'follow' : 'error', signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESPONSE_INVALID', true, 'HF HTTP request failed.');
    }
    if (!response.ok && !((options.resultRead || options.allowNotFound) && response.status === 404)) {
      await response.body?.cancel().catch(() => undefined);
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESPONSE_INVALID', response.status === 429 || response.status >= 500,
        'HF HTTP request returned an unsuccessful status.');
    }
    return response;
  }

  async json(path: string, options?: Parameters<HfJobsHttpV1['request']>[1]): Promise<unknown> {
    const response = await this.request(path, options);
    return this.decodeJson(response);
  }

  async decodeJson(response: Response): Promise<unknown> {
    try { return JSON.parse(await readBoundedHfBodyV1(response, 4 * 1024 * 1024)); }
    catch (error) {
      if (error instanceof ExperimentFoundationHfJobsErrorV1) throw error;
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF response is not valid JSON.');
    }
  }

  async whoami(): Promise<{ name: string }> {
    const result = await this.json('/api/whoami-v2');
    if (!isHfObjectV1(result) || typeof result.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/u.test(result.name)) {
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF identity response is invalid.');
    }
    return { name: result.name };
  }
}

export async function readBoundedHfBodyV1(response: Response, maximum: number): Promise<string> {
  const reader = response.body?.getReader();
  const invalid = () => new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESULT_INVALID', false, 'HF response byte size or UTF-8 encoding is invalid.');
  if (!reader) throw invalid();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    if (Number(response.headers.get('content-length')) > maximum) throw invalid();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maximum) throw invalid();
      chunks.push(chunk.value);
    }
    if (size === 0) throw invalid();
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks, size)); }
    catch { throw invalid(); }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ExperimentFoundationHfJobsErrorV1) throw error;
    throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESULT_READ_FAILED', true, 'HF response body could not be read.');
  } finally { reader.releaseLock(); }
}
export function isHfObjectV1(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function asObject(value: unknown): Record<string, unknown> {
  if (!isHfObjectV1(value)) throw new Error('Expected object.');
  return value;
}
