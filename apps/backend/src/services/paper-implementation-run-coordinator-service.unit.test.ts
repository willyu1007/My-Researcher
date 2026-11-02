import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PAPER_IMPLEMENTATION_RUNTIME_ADMISSION_RECORD_SCHEMA_VERSION,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_RISK_DIMENSIONS,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
  type PaperImplementationFeasibilityPlanningRoleOutput,
  type PaperImplementationFeasibilityProbePlanCandidateProposal,
  type PaperImplementationRouteCandidateProposal,
  type PaperImplementationRoutePlanningRoleOutput,
  type PaperImplementationRouteSkepticDisposition,
  type PaperImplementationRuntimeAdmissionRecord,
  type PaperImplementationValidationCycleCandidateProposal,
  type PaperImplementationValidationCyclePlanningRoleOutput,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  PaperImplementationCoordinatorLaneId,
  PaperImplementationCoordinatorRun,
  PaperImplementationCoordinatorStep,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-coordinator-contracts';
import type {
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryPaperImplementationAiWorkflowHarnessRepository } from '../repositories/in-memory-paper-implementation-ai-workflow-harness-repository.js';
import { InMemoryPaperImplementationMotiveRepository } from '../repositories/in-memory-paper-implementation-motive-repository.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import {
  InMemoryPaperImplementationCoordinatorRepository,
} from '../repositories/in-memory-paper-implementation-coordinator-repository.js';
import type {
  PaperImplementationCoordinatorRepository,
} from '../repositories/paper-implementation-coordinator.repository.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { PaperImplementationRoutePlanningRuntimeService } from './paper-implementation-route-planning-runtime-service.js';
import {
  PaperImplementationValidationCyclePlanningRuntimeService,
} from './paper-implementation-validation-cycle-planning-runtime-service.js';
import {
  PaperImplementationFeasibilityPlanningRuntimeService,
} from './paper-implementation-feasibility-planning-runtime-service.js';
import {
  PaperImplementationMotiveDecompositionRuntimeService,
} from './paper-implementation-motive-decomposition-runtime-service.js';
import {
  PaperImplementationMotiveEvolutionRuntimeService,
} from './paper-implementation-motive-evolution-runtime-service.js';
import {
  PaperImplementationEvidenceBoardCurationRuntimeService,
} from './paper-implementation-evidence-board-curation-runtime-service.js';
import type {
  PaperImplementationRoutePlanningRuntimeResult,
} from './paper-implementation-route-planning-runtime-service.js';
import {
  buildPaperImplementationRuntimeOperationalTelemetry,
} from './paper-implementation-runtime-operational-telemetry.js';
import {
  PaperImplementationCrossBoardSynthesisRuntimeService,
} from './paper-implementation-cross-board-synthesis-runtime-service.js';
import {
  PaperImplementationRunCoordinatorService,
  type PaperImplementationRunCoordinatorServiceOptions,
} from './paper-implementation-run-coordinator-service.js';
import type {
  TopicSelectionAgentInvocationResult,
} from './topic-selection-agent-orchestrator-service.js';

const PROJECT_ID = 'implementation_project_run_coordinator_001';
const TITLE_CARD_ID = 'title_card_run_coordinator_001';
const NOW = '2026-07-11T10:00:00.000Z';
const ROUTE_CANDIDATE_KEY = 'exploratory_route_candidate';
const CYCLE_CANDIDATE_KEY = 'exploratory_cycle_candidate';

interface StubInvocationInput<T> {
  node_id: string;
  workflow_run_id: string;
  node_attempt_id: string;
  invocation_attempt_id?: string | null;
  execution_mode: string;
  executor_kind: string;
  run_mode: string;
  profile_id: string;
  output_contract: string;
  prompt: { promptTemplateId: string; version: string };
  schema_name: string;
  messages: Array<{ role: string; content: string }>;
  mocked_output?: { output: T } | null;
}

/**
 * Fixture-echo orchestrator: returns the request's mocked_output with
 * provenance echoing the invocation input (so provenance-drift checks pass),
 * and rewrites the motive-evolution challenger echo from the prior designer
 * role artifact material embedded in the user message — mirroring the
 * behavior of the provider-level StubMotiveEvolutionGateway used by the
 * runtime routes integration suite.
 */
class MockedFixtureAgentOrchestrator {
  readonly calls: Array<{ node_id: string }> = [];
  /** Full invocation inputs (B3: lets tests assert the built slot request context). */
  readonly invocations: StubInvocationInput<unknown>[] = [];
  /** Test hook run at the start of every invocation (e.g. lease takeover). */
  onInvoke: (() => Promise<void>) | null = null;

  async invokeStructuredOutput<T>(
    input: StubInvocationInput<T>,
  ): Promise<TopicSelectionAgentInvocationResult<T>> {
    if (this.onInvoke) {
      await this.onInvoke();
    }
    this.calls.push({ node_id: input.node_id });
    this.invocations.push(input as StubInvocationInput<unknown>);
    const fixtureOutput = input.mocked_output?.output ?? null;
    if (fixtureOutput === null) {
      throw new Error(`Coordinator test orchestrator requires mocked_output for ${input.node_id}.`);
    }
    let output: T = fixtureOutput;
    if (input.node_id === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID) {
      const prior = priorDesignerMaterial(input.messages);
      if (prior) {
        output = {
          ...(fixtureOutput as Record<string, unknown>),
          designer_role_artifact_ref: prior.artifact_ref,
          designer_role_artifact_hash: prior.artifact_hash,
          option_set_hash: prior.option_set_hash,
        } as T;
      }
    }
    const outputHash = hash(output);
    const provenance = {
      workflow_run_id: input.workflow_run_id,
      node_id: input.node_id,
      node_attempt_id: input.node_attempt_id,
      invocation_attempt_id: input.invocation_attempt_id ?? `${input.node_attempt_id}.call-1`,
      execution_mode: input.execution_mode,
      executor_kind: input.executor_kind,
      source_kind: 'mock_fixture',
      non_provider: true,
      run_mode: input.run_mode,
      profile_id: input.profile_id,
      profile_version: 'v1',
      profile_hash: hash(input.profile_id),
      model_option_id: null,
      normalized_params_hash: null,
      capability_degraded: false,
      capability_degrade_reason: null,
      output_contract: input.output_contract,
      prompt_template_id: input.prompt.promptTemplateId,
      prompt_template_version: input.prompt.version,
      schema_name: input.schema_name,
      prompt_packet_hash: hash(`prompt:${input.node_attempt_id}`),
      prompt_packet_cache_status: 'not_applicable',
      prompt_packet_cache_result_ref: null,
      prompt_packet_cache_result_hash: null,
      response_hash: outputHash,
      structured_output_hash: outputHash,
      cache_status: 'not_applicable',
      response_reuse_ref: null,
      telemetry: null,
    };
    const validation = { valid: true, error_count: 0, errors: [] };
    const tokenBudgetGateResult = {
      provider_id: null,
      model_id: null,
      profile_id: input.profile_id,
      model_option_id: null,
      estimated_input_tokens: 1200,
      estimated_output_tokens: 2400,
      context_window_tokens: 128000,
      schema_overhead_tokens: 1200,
      decision: 'within_budget',
      compression_strategy_ref: {
        ref_type: 'compression_strategy',
        ref_id: `${input.node_id}.context-compression`,
        title_card_id: null,
        version_id: null,
      },
      blocker_codes: [],
      warning_codes: [],
    };
    return {
      schema_version: 'v1',
      node_id: input.node_id,
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      status: 'succeeded',
      structured_output: output,
      provenance,
      validation,
      token_budget_gate_result: tokenBudgetGateResult,
      warning_codes: [],
      blocker_codes: [],
      error_code: null,
      audit_snapshot: {
        schema_version: 'topic-selection-agent-invocation-audit-v1',
        node_id: input.node_id,
        workflow_run_id: input.workflow_run_id,
        node_attempt_id: input.node_attempt_id,
        status: 'succeeded',
        provenance,
        token_budget_gate_result: tokenBudgetGateResult,
        validation,
        warning_codes: [],
        blocker_codes: [],
        error_code: null,
        created_at: NOW,
      },
      created_at: NOW,
      audit_artifact_ref: null,
    } as unknown as TopicSelectionAgentInvocationResult<T>;
  }
}

function priorDesignerMaterial(
  messages: Array<{ role: string; content: string }>,
): { artifact_ref: TopicSelectionFunctionalRef; artifact_hash: string; option_set_hash: string } | null {
  const userMessage = messages.find((message) => message.role === 'user')?.content;
  if (!userMessage) {
    return null;
  }
  try {
    const parsed = JSON.parse(userMessage) as {
      prior_role_artifacts?: Array<{
        artifact_ref?: TopicSelectionFunctionalRef;
        artifact_hash?: string;
        option_set_hash?: string | null;
      }>;
    };
    const prior = parsed.prior_role_artifacts?.[0];
    if (!prior?.artifact_ref || !prior.artifact_hash || !prior.option_set_hash) {
      return null;
    }
    return {
      artifact_ref: prior.artifact_ref,
      artifact_hash: prior.artifact_hash,
      option_set_hash: prior.option_set_hash,
    };
  } catch {
    return null;
  }
}

class CrashOnceCoordinatorRepository implements PaperImplementationCoordinatorRepository {
  updateCalls = 0;
  crashed = false;

  constructor(
    private readonly inner: PaperImplementationCoordinatorRepository,
    private readonly crashOnUpdateCall: number,
  ) {}

  createCoordinatorRun: PaperImplementationCoordinatorRepository['createCoordinatorRun'] =
    (run) => this.inner.createCoordinatorRun(run);

  findCoordinatorRunById: PaperImplementationCoordinatorRepository['findCoordinatorRunById'] =
    (projectId, runId) => this.inner.findCoordinatorRunById(projectId, runId);

  listCoordinatorRunsByProject: PaperImplementationCoordinatorRepository['listCoordinatorRunsByProject'] =
    (projectId) => this.inner.listCoordinatorRunsByProject(projectId);

  // R6: the wrapper must forward `options` — dropping it would silently
  // strip the holder fence from every guarded write under test.
  updateCoordinatorRun: PaperImplementationCoordinatorRepository['updateCoordinatorRun'] = (run, options) => {
    this.updateCalls += 1;
    if (!this.crashed && this.updateCalls === this.crashOnUpdateCall) {
      this.crashed = true;
      throw new Error('simulated coordinator crash');
    }
    return this.inner.updateCoordinatorRun(run, options);
  };

  acquireCoordinatorRunLease: PaperImplementationCoordinatorRepository['acquireCoordinatorRunLease'] =
    (projectId, runId, lease, now) => this.inner.acquireCoordinatorRunLease(projectId, runId, lease, now);

  createCoordinatorStep: PaperImplementationCoordinatorRepository['createCoordinatorStep'] =
    (step) => this.inner.createCoordinatorStep(step);

  listCoordinatorSteps: PaperImplementationCoordinatorRepository['listCoordinatorSteps'] =
    (projectId, runId) => this.inner.listCoordinatorSteps(projectId, runId);
}

test('coordinator lane A single advance completes with chained artifact lineage', async () => {
  const fixture = coordinatorFixture();
  const run = await fixture.coordinator.createCoordinatorRun(PROJECT_ID, laneACreateRequest());
  assert.equal(run.run_status, 'created');

  const advanced = await fixture.coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_lane_a',
  });

  assert.equal(advanced.run.run_status, 'completed');
  assert.equal(advanced.run.lease, null);
  assert.equal(advanced.run.consumed.steps, 4);
  assert.equal(advanced.run.consumed.provider_calls, 0);
  assert.equal(advanced.steps.length, 4);
  assert.deepEqual(advanced.steps.map((step) => step.outcome), ['passed', 'passed', 'passed', 'passed']);
  assert.deepEqual(advanced.steps.map((step) => step.slot_id), [
    PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
    PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID,
    PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
    PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  ]);
  for (const step of advanced.steps) {
    assert.ok(step.runtime_artifact_ref);
    assert.ok(step.runtime_artifact_hash);
    assert.ok(step.admission_ref);
  }
  assert.equal(advanced.steps[0]?.decision_record?.selected_candidate_key, ROUTE_CANDIDATE_KEY);
  assert.equal(advanced.steps[2]?.decision_record?.selected_candidate_key, CYCLE_CANDIDATE_KEY);

  // Chained lineage: every downstream final artifact echoes the admitted
  // upstream final artifact hash the coordinator injected from step records.
  const skepticFinal = await fixture.finalArtifactPayload(PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID);
  assert.equal(skepticFinal.reviewed_route_proposal_hash, advanced.steps[0]?.runtime_artifact_hash);
  assert.deepEqual(skepticFinal.reviewed_candidate_keys, [ROUTE_CANDIDATE_KEY]);
  const cycleFinal = await fixture.finalArtifactPayload(PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID);
  assert.equal(cycleFinal.reviewed_route_proposal_hash, advanced.steps[0]?.runtime_artifact_hash);
  assert.equal(cycleFinal.reviewed_route_skeptic_artifact_hash, advanced.steps[1]?.runtime_artifact_hash);
  const feasibilityFinal = await fixture.finalArtifactPayload(PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID);
  assert.equal(feasibilityFinal.reviewed_validation_cycle_artifact_hash, advanced.steps[2]?.runtime_artifact_hash);
  assert.equal(feasibilityFinal.reviewed_route_proposal_hash, advanced.steps[0]?.runtime_artifact_hash);
  assert.equal(feasibilityFinal.reviewed_route_skeptic_artifact_hash, advanced.steps[1]?.runtime_artifact_hash);
  assert.deepEqual(feasibilityFinal.reviewed_cycle_candidate_keys, [CYCLE_CANDIDATE_KEY]);
  assert.deepEqual(feasibilityFinal.reviewed_route_candidate_keys, [ROUTE_CANDIDATE_KEY]);

  const fetched = await fixture.coordinator.getCoordinatorRun(PROJECT_ID, run.coordinator_run_id);
  assert.equal(fetched.run.run_status, 'completed');
  assert.equal(fetched.steps.length, 4);
});

test('coordinator concurrent double advance executes once and rejects the loser with 409', async () => {
  const fixture = coordinatorFixture();
  const run = await fixture.coordinator.createCoordinatorRun(PROJECT_ID, laneACreateRequest());

  const [first, second] = await Promise.allSettled([
    fixture.coordinator.advance(PROJECT_ID, run.coordinator_run_id, { holder_id: 'holder_one' }),
    fixture.coordinator.advance(PROJECT_ID, run.coordinator_run_id, { holder_id: 'holder_two' }),
  ]);

  const fulfilled = [first, second].filter((entry) => entry.status === 'fulfilled');
  const rejected = [first, second].filter((entry) => entry.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const rejection = (rejected[0] as PromiseRejectedResult).reason as unknown;
  assert.ok(rejection instanceof AppError);
  assert.equal(rejection.statusCode, 409);
  assert.equal(rejection.errorCode, 'CONCURRENT_ADVANCE');

  const winner = (fulfilled[0] as PromiseFulfilledResult<{ run: PaperImplementationCoordinatorRun; steps: PaperImplementationCoordinatorStep[] }>).value;
  assert.equal(winner.run.run_status, 'completed');
  assert.equal(winner.steps.length, 4);
  const architectureArtifacts = await fixture.runtimeRepository.listRuntimeArtifacts(PROJECT_ID, {
    slot_id: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
  });
  // Single execution: one role + one final artifact — no duplicated slot run.
  assert.equal(architectureArtifacts.length, 2);
});

test('coordinator crash re-advance resumes from the breakpoint without duplicate steps or artifacts', async () => {
  const fixture = coordinatorFixture();
  // Crash on the run-state update after the third persisted step: steps 0..2
  // are durable, the run stays advancing. Update calls per executed step are
  // pre-slot heartbeat + pre-persistStep heartbeat (R5) + post-step counter
  // write, so the post-step write of step 2 is the ninth update call.
  const crashRepository = new CrashOnceCoordinatorRepository(fixture.coordinatorRepository, 9);
  const coordinator = fixture.buildCoordinator(crashRepository);
  const run = await coordinator.createCoordinatorRun(PROJECT_ID, laneACreateRequest());

  await assert.rejects(
    () => coordinator.advance(PROJECT_ID, run.coordinator_run_id, { holder_id: 'holder_crash' }),
    /simulated coordinator crash/,
  );

  const afterCrash = await coordinator.getCoordinatorRun(PROJECT_ID, run.coordinator_run_id);
  assert.equal(afterCrash.run.run_status, 'advancing');
  // R5: the crash path best-effort releases the loser's own lease so the run
  // is not trapped under a live lease until TTL expiry.
  assert.equal(afterCrash.run.lease, null);
  assert.equal(afterCrash.steps.length, 3);
  assert.deepEqual(afterCrash.steps.map((step) => step.outcome), ['passed', 'passed', 'passed']);

  // R5: with the lease released, the re-advance proceeds IMMEDIATELY (no
  // clock advance to expire the lease) and resumes from the breakpoint:
  // only the remaining step runs, no step or artifact repeats.
  const recovered = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_recovery',
  });
  assert.equal(recovered.run.run_status, 'completed');
  assert.equal(recovered.steps.length, 4);
  assert.deepEqual(
    [...new Set(recovered.steps.map((step) => step.step_index))].sort(),
    [0, 1, 2, 3],
  );
  assert.equal(
    new Set(recovered.steps.map((step) => step.node_attempt_id)).size,
    recovered.steps.length,
  );
  for (const slotId of [
    PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
    PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID,
    PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
    PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  ]) {
    const artifacts = await fixture.runtimeRepository.listRuntimeArtifacts(PROJECT_ID, { slot_id: slotId });
    assert.equal(artifacts.length, 2, `expected exactly one run (role+final) for ${slotId}`);
  }
});

test('coordinator budget raise is monotonic under interleaving and never shrinks the envelope', async () => {
  // R2: a raise validated against a STALE snapshot (envelope 2) must not
  // shrink an envelope a concurrent raise already grew to 10 — the apply
  // step takes max(post-lock envelope, raise) per dimension.
  const fixture = coordinatorFixture();
  const inner = fixture.coordinatorRepository;
  let armed = false;
  const interleavingRepository: PaperImplementationCoordinatorRepository = {
    createCoordinatorRun: (record) => inner.createCoordinatorRun(record),
    findCoordinatorRunById: (projectId, runId) => inner.findCoordinatorRunById(projectId, runId),
    listCoordinatorRunsByProject: (projectId) => inner.listCoordinatorRunsByProject(projectId),
    updateCoordinatorRun: (record, options) => inner.updateCoordinatorRun(record, options),
    createCoordinatorStep: (step) => inner.createCoordinatorStep(step),
    listCoordinatorSteps: (projectId, runId) => inner.listCoordinatorSteps(projectId, runId),
    acquireCoordinatorRunLease: async (projectId, runId, lease, now) => {
      if (armed) {
        armed = false;
        const stored = await inner.findCoordinatorRunById(projectId, runId);
        assert.ok(stored);
        // Interleaving injection: a concurrent raise to 10 completes AFTER
        // our request validated raise 7 against the stale envelope 2, but
        // BEFORE our lease CAS.
        await inner.updateCoordinatorRun({
          ...stored,
          budget_envelope: { ...stored.budget_envelope, max_steps: 10 },
          budget_raise_events: [
            ...(stored.budget_raise_events ?? []),
            {
              raised_at: NOW,
              from: { ...stored.budget_envelope },
              to: { ...stored.budget_envelope, max_steps: 10 },
              holder_id: 'holder_interleaved_winner',
            },
          ],
        });
      }
      return inner.acquireCoordinatorRunLease(projectId, runId, lease, now);
    },
  };
  const coordinator = fixture.buildCoordinator(interleavingRepository);
  const run = await coordinator.createCoordinatorRun(PROJECT_ID, {
    ...laneACreateRequest(),
    budget_envelope: { max_steps: 2, max_provider_calls: 8 },
  });
  const exhausted = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_monotonic_park',
  });
  assert.equal(exhausted.run.run_status, 'budget_exhausted');

  armed = true;
  const resumed = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_monotonic_raise',
    raise_budget_envelope: { max_steps: 7 },
  });
  assert.equal(resumed.run.run_status, 'completed');
  // The envelope KEEPS the concurrent winner's 10 — the stale raise 7 can
  // only be absorbed, never applied as a reduction.
  assert.equal(resumed.run.budget_envelope.max_steps, 10);
  // Both raises are on the audit trail; the superseded one records
  // from === to at the winner's level.
  assert.equal(resumed.run.budget_raise_events?.length, 2);
  assert.equal(resumed.run.budget_raise_events?.[0]?.holder_id, 'holder_interleaved_winner');
  assert.deepEqual(resumed.run.budget_raise_events?.[1], {
    raised_at: NOW,
    from: { max_steps: 10, max_provider_calls: 8 },
    to: { max_steps: 10, max_provider_calls: 8 },
    holder_id: 'holder_monotonic_raise',
  });
});

// S4-D: the two blocked-lane outcomes that reach the classifier. `passed` and
// `waiting_review` never enqueue, so they never reach classification.

test('coordinator distrusts slot-sourced budget and trace blocker codes for terminal state and queue routing', async () => {
  // F5/R4: coordinator-owned codes riding a PROVIDER-CALL-CARRYING slot
  // result (LLM ran — potentially LLM-influenced output) must not park the
  // run as budget_exhausted nor route the queue item into
  // trace_repair/loop_budget_review. (The zero-provider-call preflight echo
  // channel is the trusted counterpart — see the R4 trust-rule test.)
  const fixture = coordinatorFixture();
  const realRoute = fixture.routePlanningRuntime;
  let intercepted = false;
  const coordinator = fixture.buildCoordinator(undefined, {
    routePlanningRuntime: {
      runRouteArchitecture: async (projectId, request) => {
        if (!intercepted) {
          intercepted = true;
          // R9: a REJECTED final admission still carries the raw
          // runtime_artifact_id — the step projection must not surface a
          // half lineage pair (id without admitted hash).
          return stubBlockedRouteArchitectureResult({
            providerCallCount: 1,
            blockerCodes: ['TIER_BUDGET_INSUFFICIENT', 'TRACE_REPAIR_FORGED'],
            finalAdmissionRecord: rejectedFinalAdmissionRecord(),
          });
        }
        return realRoute.runRouteArchitecture(projectId, request);
      },
      runRouteSkepticReview: (projectId, request) => realRoute.runRouteSkepticReview(projectId, request),
    },
  });
  const run = await coordinator.createCoordinatorRun(PROJECT_ID, laneACreateRequest());

  const advanced = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_slot_codes',
  });
  assert.equal(advanced.run.run_status, 'blocked');
  assert.notEqual(advanced.run.run_status, 'budget_exhausted');
  assert.equal(advanced.steps.length, 1);
  assert.equal(advanced.steps[0]?.outcome, 'blocked');
  assert.equal(advanced.steps[0]?.provider_call_count, 1);
  // The persisted step keeps the full blocker union for audit.
  assert.ok(advanced.steps[0]?.blocker_codes.includes('TIER_BUDGET_INSUFFICIENT'));
  assert.ok(advanced.steps[0]?.blocker_codes.includes('TRACE_REPAIR_FORGED'));
  // R9: no half lineage — the rejected admission projects neither the id
  // nor the hash, while the admission ref itself stays on the record.
  assert.equal(advanced.steps[0]?.runtime_artifact_id, null);
  assert.equal(advanced.steps[0]?.runtime_artifact_hash, null);
  assert.equal(advanced.steps[0]?.admission_ref?.ref_id, 'admission_rejected_slot_codes');

  const queueItems = await fixture.harnessRepository.listDecisionWorkQueueItems(PROJECT_ID);
  assert.equal(queueItems.length, 1);
  // S4-D: a provider-call-carrying (untrusted) block with only slot-sourced
  // codes routes to the generic human_review fallback — the forged coordinator
  // codes gain NO trusted routing (not trace_repair, not loop_budget_review)
  // and no longer land the retired unclassified bucket.
  assert.equal(queueItems[0]?.queue_type, 'human_review');
  assert.notEqual(queueItems[0]?.queue_type, 'trace_repair');
  assert.notEqual(queueItems[0]?.queue_type, 'loop_budget_review');
  // R3: the slot-sourced strings never enter the dedup segment.
  assert.equal(queueItems[0]?.dedup_key, [
    'coordinator',
    run.coordinator_run_id,
    PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
    'outcome:blocked',
  ].join(':'));

  // Not terminal: the run stays re-advanceable (blocked, not exhausted).
  const resumed = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_slot_codes_retry',
    slot_request_payload_overrides: {
      [PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID]: routeArchitecturePayload(),
    },
  });
  assert.equal(resumed.run.run_status, 'completed');
});

test('coordinator stale holder persistence fails after a lease takeover without overwriting the new holder', async () => {
  // F3: once another holder takes over an expired lease, every guarded write
  // from the stale holder must fail instead of clobbering the successor.
  const fixture = coordinatorFixture();
  const run = await fixture.coordinator.createCoordinatorRun(PROJECT_ID, laneACreateRequest());

  fixture.orchestrator.onInvoke = async () => {
    fixture.orchestrator.onInvoke = null;
    // The victim's lease is live; simulate expiry then a takeover while the
    // victim is inside the slot execution.
    fixture.clock.value = '2026-07-11T10:30:00.000Z';
    const stolen = await fixture.coordinatorRepository.acquireCoordinatorRunLease(
      PROJECT_ID,
      run.coordinator_run_id,
      {
        holder_id: 'holder_thief',
        heartbeat_at: fixture.clock.value,
        expires_at: '2026-07-11T11:30:00.000Z',
      },
      fixture.clock.value,
    );
    assert.ok(stolen, 'takeover of the expired lease must succeed');
  };

  await assert.rejects(
    () => fixture.coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
      holder_id: 'holder_takeover_victim',
    }),
    (error: unknown) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'VERSION_CONFLICT'
      && /lease is no longer held/.test(error.message),
  );

  // The new holder's run state is untouched by the stale holder. R5: the
  // stale holder's best-effort lease release is fenced on ITSELF, so the
  // successor's live lease survives.
  const after = await fixture.coordinatorRepository.findCoordinatorRunById(
    PROJECT_ID,
    run.coordinator_run_id,
  );
  assert.equal(after?.run_status, 'advancing');
  assert.equal(after?.lease?.holder_id, 'holder_thief');
  assert.equal(after?.consumed.steps, 0);

  // R5: the fence fired at the pre-persistStep heartbeat — the stale
  // holder's slot result was discarded and NO step row landed.
  const orphanCheck = await fixture.coordinatorRepository.listCoordinatorSteps(
    PROJECT_ID,
    run.coordinator_run_id,
  );
  assert.equal(orphanCheck.length, 0, 'the fenced-out holder must not persist its slot result');

  // The run is not stuck: the live lease holder advances immediately and
  // step 0 runs exactly once more (a fresh attempt, no duplicate from the
  // victim).
  const resumed = await fixture.coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_thief',
  });
  assert.equal(resumed.run.run_status, 'completed');
  assert.equal(resumed.steps.filter((step) => step.step_index === 0).length, 1);
});

test('coordinator re-advance rebuilds consumed budget from persisted steps after a counter-write crash', async () => {
  // F6: after a crash between step persistence and the run counter write,
  // the re-advance must rebuild consumed from the steps table — otherwise
  // the crashed step's spend escapes the budget envelope.
  const fixture = coordinatorFixture();
  // pre-slot hb(1), pre-persistStep hb(2, R5), post-step-0(3): crash on the
  // post-step counter write of step 0.
  const crashRepository = new CrashOnceCoordinatorRepository(fixture.coordinatorRepository, 3);
  const coordinator = fixture.buildCoordinator(crashRepository);
  const run = await coordinator.createCoordinatorRun(PROJECT_ID, {
    ...laneACreateRequest(),
    budget_envelope: { max_steps: 3, max_provider_calls: 16 },
  });

  await assert.rejects(
    () => coordinator.advance(PROJECT_ID, run.coordinator_run_id, { holder_id: 'holder_consumed_crash' }),
    /simulated coordinator crash/,
  );
  const afterCrash = await coordinator.getCoordinatorRun(PROJECT_ID, run.coordinator_run_id);
  assert.equal(afterCrash.steps.length, 1);
  assert.equal(afterCrash.run.consumed.steps, 0, 'the crash left the counter under-counted');
  // R5: the loser released its own lease, so the recovery advance below runs
  // immediately without waiting out the TTL.
  assert.equal(afterCrash.run.lease, null);

  const recovered = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_consumed_recovery',
  });
  // With the rebuilt counter the crashed step counts against max_steps=3, so
  // the run parks as budget_exhausted after three executed steps — it must
  // NOT sneak a fourth step through the under-counted envelope.
  assert.equal(recovered.run.run_status, 'budget_exhausted');
  assert.equal(recovered.steps.length, 3);
  assert.equal(recovered.run.consumed.steps, 3);
  assert.equal(
    recovered.run.consumed.provider_calls,
    recovered.steps.reduce((sum, step) => sum + step.provider_call_count, 0),
  );

  // F2 closure: a budget raise resumes the recovered run to completion.
  const completed = await coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_consumed_raise',
    raise_budget_envelope: { max_steps: 8 },
  });
  assert.equal(completed.run.run_status, 'completed');
  assert.equal(completed.run.consumed.steps, 4);
});

function implementationProjectFixture(
  lifecycleStatus: ImplementationProject['lifecycle_status'] = 'active',
): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: `${PROJECT_ID}_intake_snapshot`,
    workspace_id: 'workspace_001',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: `${PROJECT_ID}_bridge`,
    bridge_payload_hash: 'bridge_payload_hash_001',
    target_paper_project_ref: null,
    lifecycle_status: lifecycleStatus,
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
}

function projectRepositoryFixture(
  project: ImplementationProject | null,
): InMemoryPaperImplementationRepository {
  const repository = new InMemoryPaperImplementationRepository();
  if (project) {
    void repository.createBootstrap({
      implementation_project: project,
      intake_snapshot: {
        intake_snapshot_id: project.intake_snapshot_id,
        implementation_project_id: project.implementation_project_id,
        workspace_id: project.workspace_id,
        title_card_id: project.title_card_id,
        paper_project_bridge_id: project.paper_project_bridge_id,
        paper_project_bridge_ref: {
          ref_type: 'paper_project_bridge',
          ref_id: project.paper_project_bridge_id,
          title_card_id: project.title_card_id,
          version_id: null,
        },
        bridge_payload_hash: project.bridge_payload_hash,
        promotion_decision_id: 'promotion_decision_001',
        promotion_decision_ref: {
          ref_type: 'promotion_decision',
          ref_id: 'promotion_decision_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_commitment_profile_id: 'promotion_commitment_profile_001',
        promotion_commitment_profile_ref: {
          ref_type: 'promotion_commitment_profile',
          ref_id: 'promotion_commitment_profile_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_id: 'promotion_input_snapshot_001',
        promotion_input_snapshot_ref: {
          ref_type: 'promotion_input_snapshot',
          ref_id: 'promotion_input_snapshot_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        topic_package_id: 'topic_package_001',
        package_version: 'v1',
        source_status: 'active',
        snapshot_hashes: {
          bundle_hash: 'bundle_hash_001',
          package_snapshot_hash: 'package_snapshot_hash_001',
          package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
          promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        },
        source_refs: [],
        accepted_risk_refs: [],
        condition_refs: [],
        early_check_obligations: [],
        working_copy_payload: {
          editable_title: 'Working paper title',
          problem_statement: 'Problem statement.',
          contribution_summary: 'Contribution summary.',
          evaluation_plan: 'Evaluation plan.',
          initial_planning_notes: [],
          claim_ceiling: 'Bounded claim ceiling.',
          prohibited_claims: [],
          conditions: [],
          accepted_risk_refs: [],
          early_check_obligations: [],
          source_lineage_summary: {},
        },
        working_copy_payload_hash: 'working_copy_payload_hash_001',
        source_handoff: {} as never,
        target_paper_project_ref: null,
        intake_snapshot_hash: 'intake_snapshot_hash_001',
        policy_version_id: 'policy_v1',
        created_by: 'system',
        created_at: NOW,
      },
    });
  }
  return repository;
}

function coordinatorFixture(
  project: ImplementationProject | null = implementationProjectFixture(),
) {
  let sequence = 0;
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const clock = { value: NOW };
  const now = () => clock.value;
  const runtimeRepository = new InMemoryPaperImplementationRuntimeRepository();
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository: runtimeRepository,
    idFactory,
    now,
  });
  const projectRepository = projectRepositoryFixture(project);
  const orchestrator = new MockedFixtureAgentOrchestrator();
  const slotServiceOptions = {
    projectRepository,
    runtimeAdmission,
    agentOrchestrator: orchestrator,
    idFactory,
    now,
  };
  const coordinatorRepository = new InMemoryPaperImplementationCoordinatorRepository();
  const harnessRepository = new InMemoryPaperImplementationAiWorkflowHarnessRepository();
  const motiveRepository = new InMemoryPaperImplementationMotiveRepository();
  const humanConfirmationRepository = new InMemoryPaperImplementationHumanConfirmationRepository();
  const routePlanningRuntime = new PaperImplementationRoutePlanningRuntimeService(slotServiceOptions);
  const evidenceBoardCurationRuntime = new PaperImplementationEvidenceBoardCurationRuntimeService(slotServiceOptions);
  const buildCoordinator = (
    repository: PaperImplementationCoordinatorRepository = coordinatorRepository,
    overrides: Partial<PaperImplementationRunCoordinatorServiceOptions> = {},
  ) =>
    new PaperImplementationRunCoordinatorService({
      coordinatorRepository: repository,
      projectRepository,
      // Narrow enqueue-only writer literal (mirrors the app.ts wiring): the
      // coordinator must never receive the whole harness repository.
      decisionQueueWriter: {
        enqueueDecisionWorkQueueItem: (item) =>
          harnessRepository.enqueueDecisionWorkQueueItem(item),
      },
      // B3: read-only in-chain lookback literal (mirrors the app.ts wiring).
      runtimeArtifactReader: {
        findRuntimeArtifactById: (implementationProjectId, runtimeArtifactId) =>
          runtimeRepository.findRuntimeArtifactById(implementationProjectId, runtimeArtifactId),
      },
      routePlanningRuntime,
      validationCyclePlanningRuntime: new PaperImplementationValidationCyclePlanningRuntimeService(slotServiceOptions),
      feasibilityPlanningRuntime: new PaperImplementationFeasibilityPlanningRuntimeService(slotServiceOptions),
      motiveDecompositionRuntime: new PaperImplementationMotiveDecompositionRuntimeService(slotServiceOptions),
      motiveEvolutionRuntime: new PaperImplementationMotiveEvolutionRuntimeService(slotServiceOptions),
      evidenceBoardCurationRuntime,
      crossBoardSynthesisRuntime: new PaperImplementationCrossBoardSynthesisRuntimeService(slotServiceOptions),
      // T-133 confirm-and-continue read-only validators (mirrors app.ts wiring).
      motiveDecisionReader: {
        findMotiveEvolutionDecisionById: (implementationProjectId, decisionId) =>
          motiveRepository.findMotiveEvolutionDecisionById(implementationProjectId, decisionId),
      },
      confirmationReader: {
        findHumanConfirmationRecordById: (implementationProjectId, confirmationRecordId) =>
          humanConfirmationRepository.findHumanConfirmationRecordById(implementationProjectId, confirmationRecordId),
      },
      idFactory,
      now,
      leaseTtlMs: 60_000,
      ...overrides,
    });
  const coordinator = buildCoordinator();
  const finalArtifact = async (slotId: string) => {
    const artifacts = await runtimeRepository.listRuntimeArtifacts(PROJECT_ID, {
      slot_id: slotId,
      artifact_scope: 'final',
    });
    const artifact = artifacts[0];
    assert.ok(artifact, `expected a final runtime artifact for ${slotId}`);
    return artifact;
  };
  const finalArtifactPayload = async (slotId: string) => (await finalArtifact(slotId)).artifact_payload;
  return {
    coordinator,
    buildCoordinator,
    coordinatorRepository,
    harnessRepository,
    motiveRepository,
    humanConfirmationRepository,
    runtimeRepository,
    runtimeAdmission,
    projectRepository,
    orchestrator,
    routePlanningRuntime,
    evidenceBoardCurationRuntime,
    clock,
    finalArtifact,
    finalArtifactPayload,
  };
}

function laneACreateRequest(options: {
  skepticDisposition?: PaperImplementationRouteSkepticDisposition;
  blockedRouteCandidates?: boolean;
  routePreflightBlockerCodes?: string[];
} = {}) {
  return {
    lane_id: 'validation-planning' as PaperImplementationCoordinatorLaneId,
    run_mode: 'mock' as const,
    execution_mode: 'mocked_llm' as const,
    budget_envelope: { max_steps: 8, max_provider_calls: 16 },
    slot_request_payloads: {
      [PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID]: routeArchitecturePayload({
        blockedCandidates: options.blockedRouteCandidates ?? false,
        preflightBlockerCodes: options.routePreflightBlockerCodes ?? [],
      }),
      [PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID]: routeSkepticPayload(options.skepticDisposition ?? 'proceed'),
      [PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID]: validationCyclePayload(),
      [PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID]: feasibilityPayload(),
    } as Record<string, Record<string, unknown>>,
  };
}

function routeArchitecturePayload(options: {
  blockedCandidates?: boolean;
  preflightBlockerCodes?: string[];
} = {}): Record<string, unknown> {
  return {
    target_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    source_refs: [
      ref('implementation_input_snapshot', 'input_snapshot_001'),
      ref('trace_manifest', 'trace_manifest_001'),
      ref('literature_evidence', 'literature_evidence_001'),
    ],
    source_hashes: [hash('snapshot'), hash('trace'), hash('literature')],
    preflight_blocker_codes: options.preflightBlockerCodes ?? [],
    mocked_role_outputs: {
      [PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_ROLE_SLOT_ID]:
        routeArchitectureRoleOutput(options.blockedCandidates ?? false),
    },
  };
}

function routeSkepticPayload(
  disposition: PaperImplementationRouteSkepticDisposition,
): Record<string, unknown> {
  return {
    target_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    source_refs: [
      ref('implementation_input_snapshot', 'input_snapshot_001'),
      ref('trace_manifest', 'trace_manifest_001'),
    ],
    source_hashes: [hash('snapshot'), hash('trace')],
    secondary_route_candidate_refs: [],
    preflight_blocker_codes: [],
    mocked_role_outputs: {
      [PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_ROLE_SLOT_ID]: routeSkepticRoleOutput(disposition),
    },
  };
}

function validationCyclePayload(): Record<string, unknown> {
  return {
    target_ref: ref('technical_route_candidate', 'technical_route_candidate_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    source_refs: [
      ref('implementation_input_snapshot', 'input_snapshot_001'),
      ref('trace_manifest', 'trace_manifest_001'),
    ],
    source_hashes: [hash('snapshot'), hash('trace')],
    secondary_route_candidate_refs: [],
    preflight_blocker_codes: [],
    mocked_role_outputs: {
      [PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_ROLE_SLOT_ID]: validationCyclePlanningRoleOutput(),
    },
  };
}

function feasibilityPayload(): Record<string, unknown> {
  return {
    target_ref: ref('validation_cycle_candidate', 'validation_cycle_candidate_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    source_refs: [
      ref('implementation_input_snapshot', 'input_snapshot_001'),
      ref('trace_manifest', 'trace_manifest_feasibility_001'),
    ],
    source_hashes: [hash('snapshot'), hash('trace-feasibility')],
    secondary_route_candidate_refs: [],
    secondary_validation_cycle_refs: [],
    secondary_feasibility_probe_refs: [],
    preflight_blocker_codes: [],
    mocked_role_outputs: {
      [PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_ROLE_SLOT_ID]: feasibilityPlanningRoleOutput(),
    },
  };
}

function routeCandidateProposal(
  candidateKey: string,
  confirmatoryMarker: boolean,
  blockerCodes: string[] = [],
): PaperImplementationRouteCandidateProposal {
  return {
    candidate_key: candidateKey,
    route_summary: `${candidateKey} proposes a bounded route candidate.`,
    expected_information_gain: 'Clarifies route feasibility before deterministic validation admission.',
    baseline_gap_status: confirmatoryMarker ? 'partial' : 'unknown',
    cited_source_refs: [ref('implementation_input_snapshot', 'input_snapshot_001')],
    trace_refs: [ref('trace_manifest', 'trace_manifest_001')],
    validation_signal_refs: [ref('validation_signal', `${candidateKey}_signal_001`)],
    dataset_refs: [ref('dataset_version', `${candidateKey}_dataset_001`)],
    metric_refs: [ref('metric', `${candidateKey}_metric_001`)],
    baseline_refs: [ref('baseline_version', `${candidateKey}_baseline_001`)],
    code_refs: [ref('code_version', `${candidateKey}_code_001`)],
    config_refs: [ref('config_snapshot', `${candidateKey}_config_001`)],
    scope_boundary: 'Proposal only; deterministic validation planning owns persisted route records.',
    confirmatory_marker: confirmatoryMarker,
    blocker_codes: blockerCodes,
    warning_codes: [],
  };
}

function routeArchitectureRoleOutput(blockedCandidates = false): PaperImplementationRoutePlanningRoleOutput {
  const candidateBlockers = blockedCandidates ? ['ROUTE_CANDIDATE_SOURCE_GAP'] : [];
  return {
    role_slot_id: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Route architecture proposed bounded route candidates.',
    cited_source_refs: [ref('implementation_input_snapshot', 'input_snapshot_001')],
    blocker_codes: [],
    warning_codes: [],
    route_candidate_proposals: [
      routeCandidateProposal(ROUTE_CANDIDATE_KEY, false, candidateBlockers),
      routeCandidateProposal('confirmatory_route_candidate', true, candidateBlockers),
    ],
  };
}

function routeSkepticRoleOutput(
  disposition: PaperImplementationRouteSkepticDisposition,
): PaperImplementationRoutePlanningRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Independent route skeptic covered all required route-risk dimensions.',
    cited_source_refs: [ref('implementation_input_snapshot', 'input_snapshot_001')],
    blocker_codes: [],
    warning_codes: [],
    // reviewed_route_proposal_ref/hash and reviewed_candidate_keys are
    // normalized slot-side (S2-C C4) from the coordinator-injected admitted
    // upstream input when the fixture leaves them null/absent.
    reviewed_route_proposal_ref: null,
    reviewed_route_proposal_hash: null,
    reviewed_candidate_keys: [ROUTE_CANDIDATE_KEY],
    checked_dimensions: [...PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_RISK_DIMENSIONS],
    risk_findings: [{
      finding_id: 'coordinator_route_risk_finding_001',
      risk_dimension: 'compute_budget',
      severity: 'warning',
      summary: 'Budget must be confirmed before deterministic route admission proceeds.',
      evidence_refs: [ref('validation_budget', 'validation_budget_001')],
      affected_candidate_keys: [ROUTE_CANDIDATE_KEY],
      required_revision_refs: [],
      blocks_route_progression: false,
    }],
    recommended_disposition: disposition,
    no_queue_side_effect: true,
  };
}

function validationCycleCandidateProposal(
  candidateKey: string,
  confirmatoryMarker: boolean,
): PaperImplementationValidationCycleCandidateProposal {
  return {
    candidate_key: candidateKey,
    reviewed_route_candidate_key: ROUTE_CANDIDATE_KEY,
    target_ref: ref('technical_route_candidate', `technical_route_candidate_${candidateKey}`),
    target_frame_summary: `${candidateKey} validates a bounded route signal before deterministic cycle admission.`,
    cycle_type: confirmatoryMarker ? 'baseline_challenge' : 'route_feasibility',
    trigger_refs: [ref('route_risk_finding', `route_risk_finding_${candidateKey}`)],
    validation_question: `Can ${candidateKey} produce a useful validation signal within the budget envelope?`,
    assumptions_under_test: ['Route context is sufficient to validate against the baseline.'],
    assertion_refs_under_test: [ref('motive_assertion', `motive_assertion_${candidateKey}`)],
    decision_if_pass: 'Admit a deterministic validation cycle draft downstream.',
    decision_if_fail: 'Park the candidate or send it back to route revision.',
    decision_if_inconclusive: 'Request more source context before deterministic validation admission.',
    expected_information_gain: confirmatoryMarker ? 'medium' : 'high',
    criteria: {
      pass_conditions: ['The validation signal isolates route merit against the baseline.'],
      fail_conditions: ['The signal cannot distinguish route merit from missing context.'],
      inconclusive_conditions: ['Dataset, metric, or budget facts are unavailable.'],
      stop_conditions: ['Budget envelope is exceeded.'],
      minimum_artifacts_required: ['route proposal artifact', 'route skeptic artifact'],
    },
    budget_envelope: {
      budget_ref: ref('validation_budget', `validation_budget_${candidateKey}`),
      iteration_budget_ref: ref('iteration_budget', `iteration_budget_${candidateKey}`),
      retry_budget: 1,
      max_runtime: '2h',
      max_compute: 'single-gpu-smoke',
      max_human_review_count: 1,
    },
    included_context_refs: [ref('route_architecture_runtime_artifact', 'route_context_001')],
    trace_refs: [ref('trace_manifest', `trace_manifest_${candidateKey}`)],
    confirmatory_marker: confirmatoryMarker,
    blocker_codes: [],
    warning_codes: [],
  };
}

function validationCyclePlanningRoleOutput(): PaperImplementationValidationCyclePlanningRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Validation-cycle planning proposed bounded cycle candidates.',
    cited_source_refs: [ref('implementation_input_snapshot', 'input_snapshot_001')],
    blocker_codes: [],
    warning_codes: [],
    // Upstream echo refs/hashes are normalized slot-side (S2-C C4) at runtime.
    cycle_candidate_proposals: [
      validationCycleCandidateProposal(CYCLE_CANDIDATE_KEY, false),
      validationCycleCandidateProposal('confirmatory_cycle_candidate', true),
    ],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_validation_cycle_side_effect: true,
  };
}

function feasibilityProbePlanCandidateProposal(
  candidateKey: string,
  confirmatoryMarker: boolean,
): PaperImplementationFeasibilityProbePlanCandidateProposal {
  return {
    candidate_key: candidateKey,
    reviewed_cycle_candidate_key: CYCLE_CANDIDATE_KEY,
    reviewed_route_candidate_key: ROUTE_CANDIDATE_KEY,
    probe_kind: confirmatoryMarker ? 'baseline_check' : 'data_feasibility',
    probe_question: `Can ${candidateKey} produce enough feasibility signal before deterministic probe admission?`,
    plan_summary: `${candidateKey} proposes a bounded feasibility probe without downstream records.`,
    expected_information_gain: confirmatoryMarker ? 'medium' : 'high',
    baseline_gap_status: confirmatoryMarker ? 'resolved' : 'open',
    primary_metric_refs: [ref('metric', `${candidateKey}_metric_001`)],
    dataset_version_refs: [ref('dataset_version', `${candidateKey}_dataset_001`)],
    baseline_version_refs: [ref('baseline_version', `${candidateKey}_baseline_001`)],
    code_version_refs: [ref('code_version', `${candidateKey}_code_001`)],
    config_refs: [ref('config_snapshot', `${candidateKey}_config_001`)],
    budget_envelope: {
      budget_ref: ref('validation_budget', `${candidateKey}_budget_001`),
      iteration_budget_ref: ref('iteration_budget', `${candidateKey}_iteration_budget_001`),
      retry_budget: 1,
      estimated_cost_class: confirmatoryMarker ? 'medium' : 'low',
      max_runtime: '2h',
      max_compute: 'single-gpu-smoke',
      max_human_review_count: 1,
    },
    stop_condition_refs: [ref('stop_condition', `${candidateKey}_stop_condition_001`)],
    trace_refs: [ref('trace_manifest', `${candidateKey}_trace_manifest_001`)],
    confirmatory_marker: confirmatoryMarker,
    blocker_codes: [],
    warning_codes: [],
  };
}

function feasibilityPlanningRoleOutput(): PaperImplementationFeasibilityPlanningRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Feasibility planning proposed bounded probe and plan-light candidates.',
    cited_source_refs: [ref('implementation_input_snapshot', 'input_snapshot_001')],
    blocker_codes: [],
    warning_codes: [],
    // Upstream echo refs/hashes and reviewed key sets are aligned by the
    // coordinator at runtime.
    probe_plan_candidate_proposals: [
      feasibilityProbePlanCandidateProposal('exploratory_probe_candidate', false),
      feasibilityProbePlanCandidateProposal('plan_light_readiness_candidate', true),
    ],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_feasibility_probe_side_effect: true,
    no_experiment_plan_light_side_effect: true,
    no_validation_cycle_side_effect: true,
  };
}

// T-124 D2-pre2: a gaps-only curation pass (the run 006/007 duplicate/
// missing-evidence shape) — the honest role passes with NO viable binding but
// WITH gap findings, so the service derives recommended_disposition='revise'.

// T-124 D2-pre2: a role-blocked curation output (technical block) — role_status
// is 'blocked', so the service derives recommended_disposition='blocked' and the
// coordinator keeps the existing terminal-blocked semantics (never waiting_review).

/**
 * R4/R9 fixture: a fully-typed REJECTED final admission record. It carries a
 * raw runtime_artifact_id but null admitted ref/hash — the exact half-lineage
 * shape the step projection must never surface.
 */
function rejectedFinalAdmissionRecord(): PaperImplementationRuntimeAdmissionRecord {
  return {
    schema_version: PAPER_IMPLEMENTATION_RUNTIME_ADMISSION_RECORD_SCHEMA_VERSION,
    admission_record_id: 'admission_rejected_slot_codes',
    implementation_project_id: PROJECT_ID,
    workflow_type: 'route_architecture',
    slot_id: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
    admission_scope: 'final',
    admission_policy_id: 'runtime-admission-policy',
    admission_policy_version: 'v1',
    runtime_artifact_ref: ref('route_architecture_runtime_artifact', 'artifact_rejected_001'),
    runtime_artifact_hash: hash('artifact_rejected_001'),
    runtime_artifact_id: 'artifact_rejected_001',
    artifact_contract_id: 'route_architecture_artifact@v1',
    target_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    created_at: NOW,
    expected_runtime_identity_hash: hash('expected-identity'),
    expected_source_hash_bundle_hash: hash('bundle'),
    expected_retrieval_packet_hash: null,
    expected_prompt_packet_hash: hash('prompt'),
    expected_output_schema_id: 'route_architecture_output@v1',
    expected_prior_role_artifact_hashes: [],
    expected_final_artifact_hash: hash('final'),
    observed_runtime_identity_hash: hash('observed-identity-drift'),
    observed_source_hash_bundle_hash: hash('bundle'),
    observed_retrieval_packet_hash: null,
    observed_prompt_packet_hash: hash('prompt'),
    observed_output_schema_id: 'route_architecture_output@v1',
    observed_prior_role_artifact_hashes: [],
    observed_output_hash: hash('output'),
    admission_status: 'rejected',
    admission_identity: {},
    admission_identity_hash: hash('admission-identity'),
    admitted_artifact_ref: null,
    admitted_artifact_hash: null,
    issue_codes: ['RUNTIME_IDENTITY_MISMATCH'],
    warning_codes: [],
  };
}

function stubBlockedRouteArchitectureResult(options: {
  providerCallCount: number;
  blockerCodes: string[];
  finalAdmissionRecord?: PaperImplementationRuntimeAdmissionRecord | null;
}): PaperImplementationRoutePlanningRuntimeResult {
  const finalAdmission = options.finalAdmissionRecord ?? null;
  return {
    run_id: 'stub_route_architecture_run',
    slot_id: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
    workflow_type: 'route_architecture',
    status: 'blocked',
    provider_call_count: options.providerCallCount,
    runtime_artifacts: [],
    admission_records: finalAdmission ? [finalAdmission] : [],
    final_runtime_artifact: null,
    final_admission_record: finalAdmission,
    blocker_codes: [...options.blockerCodes],
    warning_codes: [],
    operational_telemetry: buildPaperImplementationRuntimeOperationalTelemetry({
      runId: 'stub_route_architecture_run',
      workflowType: 'route_architecture',
      slotId: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
      status: 'blocked',
      providerCallCount: options.providerCallCount,
      artifacts: [],
      admissions: finalAdmission ? [finalAdmission] : [],
      finalArtifact: null,
      finalAdmission,
    }),
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    version_id: 'v1',
  };
}

function hash(value: unknown): string {
  return sha256Text(stableStringify(value));
}
