import type { HfJobsRealProviderProfileV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import { HfJobsHttpFake } from './experiment-foundation-hf-jobs-http-fake.js';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-repository.js';
import type { PrismaClient } from '@prisma/client';
import type {
  ExperimentFoundationExecutionBundleOutputContractV1,
  ExperimentFoundationExecutionBundleRevisionV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';

import type {
  ExperimentFoundationExecutionV2Repository,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import {
  PrismaExperimentFoundationExecutionBundleV2Repository,
} from '../repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationHfJobsTransportV1 } from '../services/experiment-foundation-hf-jobs-transport-v1.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from '../services/experiment-foundation-scientific-source-v1-service.js';
import { PrismaExperimentFoundationScientificValidationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-repository.js';
import {
  ExperimentFoundationExecutionBundleV2Service,
} from '../services/experiment-foundation-execution-bundle-v2-service.js';
import {
  ExperimentFoundationRealProviderCommandV2Worker,
} from '../services/experiment-foundation-real-provider-command-v2-worker.js';
import {
  ExperimentFoundationRealProviderIntakeV2Service,
} from '../services/experiment-foundation-real-provider-intake-v2-service.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from '../services/experiment-foundation-hf-jobs-v1-test-fixture.js';

export async function createPersistedRealProviderBundleV2(input: {
  prisma: PrismaClient;
  namespace: string;
  now: string;
  outputContractOverride?: Partial<ExperimentFoundationExecutionBundleOutputContractV1>;
}): Promise<{
  revision: ExperimentFoundationExecutionBundleRevisionV2;
  profile: HfJobsRealProviderProfileV1;
  resolver: {
    resolveActiveReadyExact(request: {
      execution_bundle_revision_id: string;
      content_hash: string;
    }): Promise<{ revision: ExperimentFoundationExecutionBundleRevisionV2 }>;
  };
}> {
  const base = createHfJobsExecutionFixture();
  const repository = new PrismaExperimentFoundationExecutionBundleV2Repository(input.prisma);
  let sequence = 0;
  const service = new ExperimentFoundationExecutionBundleV2Service({
    repository,
    now: () => input.now,
    idGenerator: (kind) => `${input.namespace}:execution-bundle:${kind}:${++sequence}`,
  });
  const draftContent = structuredClone(base.bundle.revision_content);
  Object.assign(draftContent.output_contract, input.outputContractOverride ?? {});
  if (draftContent.execution_bundle_schema_version === 'v3' && draftContent.output_contract.scientific_result_schema_version) {
    draftContent.permitted_scope = 'hf_jobs_scientific';
  }
  await service.putDraft({
    bundle_key: `${input.namespace}:execution-bundle`,
    display_name: 'Disposable real-provider execution bundle',
    expected_draft_version: null,
    draft_content: draftContent,
  });
  const frozen = await service.freezeActiveRevision({
    bundle_key: `${input.namespace}:execution-bundle`,
    expected_draft_version: 1,
  });
  return {
    revision: frozen.revision,
    profile: base.profile,
    resolver: {
      async resolveActiveReadyExact(request) {
        const exact = await repository.findActiveReadyExact(
          request.execution_bundle_revision_id,
          request.content_hash,
        );
        if (!exact) throw new Error('Exact active-ready ExecutionBundle is unavailable.');
        return { revision: exact.revision };
      },
    },
  };
}

export async function runSucceededRealProviderExecutionV2(input: {
  repository: ExperimentFoundationExecutionV2Repository;
  prisma: PrismaClient;
  runId: string;
  businessIdempotencyKey: string;
  bundle: ExperimentFoundationExecutionBundleRevisionV2;
  profile: HfJobsRealProviderProfileV1;
  now: string;
}): Promise<string[]> {
  const resolver = {
    async resolveActiveReadyExact() {
      return { revision: input.bundle };
    },
  };
  const authorizationRepository = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(input.prisma);
  const prerequisite = await input.repository.resolveRealProviderRunPrerequisite(input.runId);
  if (!prerequisite) throw new Error('Missing HF execution prerequisite.');
  await issueHfJobsTestAuthorization(authorizationRepository, prerequisite.implementation_project_id, input.now);
  const started = await new ExperimentFoundationRealProviderIntakeV2Service({
    authorizationRepository, priceSource: async () => 167,
    repository: input.repository,
    cycleClosureLookup: { async isCycleClosed() { return false; } },
    executionBundleResolver: resolver,
    profileResolver: async (prerequisite, authorization) => ({ ...input.profile,
      namespace: authorization.provider_namespace, flavor: prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor ?? 'cpu-basic',
      timeout_seconds: prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds,
    }),
    intakeEnabled: () => true,
    now: () => input.now,
  }).start(input.runId, input.businessIdempotencyKey);
  const client = new HfJobsHttpFake();
  const transport = new ExperimentFoundationHfJobsTransportV1({ fetch: client.fetch, tokenProvider: client.tokenProvider, writerTokenProvider: client.writerTokenProvider });
  const worker = new ExperimentFoundationRealProviderCommandV2Worker({
    repository: input.repository,
    transport,
    authorizationRepository,
    executionBundleResolver: resolver,
    profileResolver: async (prerequisite, authorization) => ({ ...input.profile,
      namespace: authorization.provider_namespace, flavor: prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor ?? 'cpu-basic',
      timeout_seconds: prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds,
    }),
    controlDrainEnabled: () => true,
    scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
      protocolResolver: (runId) => new PrismaExperimentFoundationScientificValidationV2Repository(input.prisma)
        .resolveEvaluationProtocol(runId),
    }),
    now: () => input.now,
  });
  const expected = started.attempts.length;
  const submitted = await worker.runOnce();
  if (submitted.completed_count !== expected) {
    throw new Error('Real-provider submit drain did not complete the exact Attempt batch.');
  }
  client.succeedAll();
  const reconciled = await worker.runOnce();
  const collected = await worker.runOnce();
  if (reconciled.completed_count !== expected || collected.completed_count !== expected) {
    throw new Error('Real-provider reconcile/collection did not complete the exact Attempt batch.');
  }
  const attempts = await input.repository.listRunAttempts(input.runId);
  const exact = attempts.filter((attempt) => (
    attempt.workflow_business_key === input.businessIdempotencyKey
    && attempt.execution_mode === 'real_provider'
    && attempt.provenance === 'real_provider'
    && attempt.lifecycle_state === 'succeeded'
    && attempt.terminal_reason_code === 'real_provider_succeeded'
  ));
  if (exact.length !== expected) {
    throw new Error('Real-provider execution did not freeze the exact succeeded Attempt batch.');
  }
  return exact
    .sort((left, right) => left.cell_key.localeCompare(right.cell_key))
    .map((attempt) => attempt.id);
}
