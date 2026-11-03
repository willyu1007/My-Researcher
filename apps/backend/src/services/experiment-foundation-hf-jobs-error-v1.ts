import type { ExperimentFoundationRealProviderReasonCodeV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';

/** Messages are fixed descriptions; provider responses and credentials never enter errors. */
export class ExperimentFoundationHfJobsErrorV1 extends Error {
  constructor(
    public readonly reasonCode: ExperimentFoundationRealProviderReasonCodeV2,
    public readonly retryable: boolean,
    message: string,
  ) {
    super(message);
    this.name = 'ExperimentFoundationHfJobsErrorV1';
  }
}

/** A local credential failure before any create request or result read. */
export class HfJobsWriterUnavailableV1 extends ExperimentFoundationHfJobsErrorV1 {
  constructor() {
    super('REAL_PROVIDER_PAYLOAD_INVALID', true, 'HF Dataset writer credential is unavailable.');
  }
}
