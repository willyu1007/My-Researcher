import { ExperimentFoundationTransientExactResultReadErrorV2 } from './experiment-foundation-aliyun-real-provider-v2-transport.js';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import { HfJobsHttpV1, isHfObjectV1, readBoundedHfBodyV1 } from './experiment-foundation-hf-jobs-http-v1.js';

export class ExperimentFoundationHfJobsExactResultReaderV1 {
  constructor(private readonly http: HfJobsHttpV1, private readonly maximumReadAttempts = 3) {
    if (!Number.isInteger(maximumReadAttempts) || maximumReadAttempts < 1 || maximumReadAttempts > 5) {
      throw new RangeError('HF exact result reads require one to five attempts.');
    }
  }

  async readExactResult(input: { output_repo_id: string; result_path: string }) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/u.test(input.output_repo_id)
      || !/^attempts\/[a-f0-9]{32}\/result\.json$/u.test(input.result_path)) {
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESULT_INVALID', false, 'HF result locator is invalid.');
    }
    const repo = input.output_repo_id.split('/').map(encodeURIComponent).join('/');
    for (let attempt = 0; attempt < this.maximumReadAttempts; attempt += 1) {
      const revision = await this.http.json(`/api/datasets/${repo}/revision/main`);
      if (!isHfObjectV1(revision) || typeof revision.sha !== 'string' || !/^[a-f0-9]{40}$/u.test(revision.sha)) {
        throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_RESULT_INVALID', false, 'HF output revision is not an exact commit SHA.');
      }
      const response = await this.http.request(`/datasets/${repo}/resolve/${revision.sha}/${input.result_path}`, { resultRead: true });
      if (response.status === 404) {
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      return {
        object_locator: `hf://datasets/${input.output_repo_id}@${revision.sha}/${input.result_path}`,
        canonical_result_bytes: await readBoundedHfBodyV1(response, 4 * 1024 * 1024),
      };
    }
    throw new ExperimentFoundationTransientExactResultReadErrorV2('HF exact result is not yet visible at the pinned output revision.');
  }
}
