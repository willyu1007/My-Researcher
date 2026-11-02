import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ExternalTrainingJob,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-contracts';
import { buildExperimentFoundationCapabilityHarness } from './experiment-foundation-capability-harness.js';
import {
  createExperimentFoundationMinimalGraph,
  experimentFoundationRef,
  type ExperimentFoundationScenarioRecord,
} from './experiment-foundation-scenario-fixtures.js';
import {
  createLocalScriptExecutionRoot,
  installLocalScriptTestEnv,
} from './experiment-foundation-external-fakes.js';

type CapabilityHarness = Awaited<ReturnType<typeof buildExperimentFoundationCapabilityHarness>>;
type InjectResponse = Awaited<ReturnType<CapabilityHarness['app']['inject']>>;

test('experiment-foundation capability harness closes scientific and Sidecar generic writers', async () => {
  const localRoot = await createLocalScriptExecutionRoot('experiment-foundation-result-');
  const restoreEnv = installLocalScriptTestEnv(localRoot.root);
  let harness: CapabilityHarness | null = null;
  try {
    harness = await buildExperimentFoundationCapabilityHarness();

    const validGraph = createExperimentFoundationMinimalGraph({
      outputRoot: localRoot.root,
      scenarioId: 'result_evidence_valid',
    });
    await seedGraphRecords(harness, validGraph.records);
    await harness.checkReadiness(
      experimentFoundationRef('training_task_spec', validGraph.trainingTaskSpec.training_task_spec_id),
    );
    const submitted = await harness.submitJob(validGraph.submitRequest);
    await harness.syncJobUntilTerminal(submitted.external_job.external_job_id);
    const closedCollect = await collectRaw(harness, submitted.external_job.external_job_id);
    assertLegacyScientificWriterClosed(harness, closedCollect);

    for (const recordKind of [
      'experiment_result',
      'result_validation_report',
      'evidence_candidate',
      'paper_experiment_sidecar',
    ]) {
      const closedCreate = await createRecordRaw(harness, recordKind, {});
      assertLegacyScientificWriterClosed(harness, closedCreate);
    }

    const failedGraph = createExperimentFoundationMinimalGraph({
      outputRoot: localRoot.root,
      scenarioId: 'result_evidence_failed',
      taskSpecOverrides: {
        args: ['-e', 'process.exit(1)'],
      },
    });
    await seedGraphRecords(harness, failedGraph.records);
    await harness.checkReadiness(
      experimentFoundationRef('training_task_spec', failedGraph.trainingTaskSpec.training_task_spec_id),
    );
    const failedSubmitted = await harness.submitJob(failedGraph.submitRequest);
    await harness.syncJobUntilTerminal(failedSubmitted.external_job.external_job_id, { expectedStatus: 'failed' });
    const failedCollect = await collectRaw(harness, failedSubmitted.external_job.external_job_id);
    assertLegacyScientificWriterClosed(harness, failedCollect);
    const unchangedFailedJob = await getJobRaw(harness, failedSubmitted.external_job.external_job_id);
    assert.deepEqual(unchangedFailedJob.result_refs, []);
    assert.deepEqual(unchangedFailedJob.partial_result_refs, []);
  } finally {
    await harness?.close();
    restoreEnv();
    await localRoot.cleanup();
  }
});

async function seedGraphRecords(
  harness: CapabilityHarness,
  records: ExperimentFoundationScenarioRecord[],
): Promise<void> {
  for (const item of records) {
    await harness.createRecord(item.record_kind, item.payload);
  }
}

async function createRecordRaw(
  harness: CapabilityHarness,
  recordKind: string,
  recordPayloadValue: Record<string, unknown>,
): Promise<InjectResponse> {
  return harness.app.inject({
    method: 'POST',
    url: '/experiment-foundation/records',
    payload: {
      record_kind: recordKind,
      payload: recordPayloadValue,
    },
  });
}

async function collectRaw(
  harness: CapabilityHarness,
  externalJobId: string,
): Promise<InjectResponse> {
  return harness.app.inject({
    method: 'POST',
    url: `/experiment-foundation/execution/jobs/${externalJobId}/collect`,
    payload: {
      source_refs: [experimentFoundationRef('test_case', 'closed_legacy_collect')],
    },
  });
}

async function getJobRaw(
  harness: CapabilityHarness,
  externalJobId: string,
): Promise<ExternalTrainingJob> {
  const response = await harness.app.inject({
    method: 'GET',
    url: `/experiment-foundation/execution/jobs/${externalJobId}`,
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json().external_job as ExternalTrainingJob;
}

function assertLegacyScientificWriterClosed(
  harness: CapabilityHarness,
  response: InjectResponse,
): void {
  harness.expectError(response, 409, 'GATE_CONSTRAINT_FAILED');
  assert.equal(
    response.json().error.details.reason_code,
    'LEGACY_SCIENTIFIC_WRITER_CLOSED',
  );
}
