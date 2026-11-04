import { gunzipSync } from 'node:zlib';
import { stableStringify } from './literature-content-processing-utils.js';

function invalid(reason: string): never {
  throw new Error(`N7_SCORE_LEDGER_${reason}`);
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('INVALID');
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) invalid('MISSING');
  return value;
}
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalid('USAGE_INVALID');
  return value;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value) invalid('INVALID');
  return value;
}
const equal = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);
const key = (instance: unknown, arm: unknown) => JSON.stringify([text(instance), text(arm)]);

export function assertN7ScoreLedger(input: {
  contract: unknown; fixtures: unknown; summary: unknown; trace: Uint8Array;
}) {
  const budget = record(record(input.contract).budget);
  const caps = record(budget.hard_caps);
  const cachedResponses = new Map<string, unknown>();
  const fixtures = new Map(list(record(input.fixtures).cases).map((value) => {
    const item = record(value);
    const facts = list(record(item.public_input).documents).map(record)
      .filter((doc) => doc.kind === 'fact').map((doc) => text(doc.source_id));
    return [text(item.instance_id), facts];
  }));
  const expected = new Map<string, string[]>();
  for (const id of list(budget.g1_case_ids)) {
    const facts = fixtures.get(text(id));
    if (!facts?.length || new Set(facts).size !== facts.length) invalid('MATERIAL_DRIFT');
    for (const arm of list(budget.g1_cells_per_case)) {
      const identity = key(id, arm);
      if (expected.has(identity)) invalid('DUPLICATE_CELL');
      expected.set(identity, facts);
    }
  }

  const summary = record(input.summary);
  if (summary.schema_version !== 'N2RExecutableConsumerReplayR62') invalid('SCHEMA');
  const trace = gunzipSync(input.trace, { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8');
  const byCell = new Map<string, Record<string, unknown>[]>();
  let frameCount = 0;
  for (const line of trace.trim().split('\n')) {
    const frame = record(JSON.parse(line));
    const identity = key(frame.instance_id, frame.arm);
    if (!expected.has(identity)) invalid('CELL_DRIFT');
    const frames = byCell.get(identity) ?? [];
    frames.push(frame);
    byCell.set(identity, frames);
    frameCount += 1;
  }
  if (frameCount !== integer(summary.transport_frames) || byCell.size !== expected.size) invalid('FRAME_GAP');

  const seen = new Set<string>();
  let totalCalls = 0, totalInput = 0, totalOutput = 0;
  for (const cell of list(summary.cells).map(record)) {
    const method = text(cell.method);
    const identity = key(cell.instance_id, `${method}.${text(cell.state_arm)}`);
    const frames = byCell.get(identity);
    const facts = expected.get(identity);
    if (!frames || !facts || seen.has(identity)) invalid('CELL_DRIFT');
    seen.add(identity);
    // An incomplete or failed cell is retained by the runner but is ineligible for adoption here.
    if (cell.status !== 'completed' || cell.unknown_output_usage !== false) invalid('CELL_INCOMPLETE');
    const ledger: unknown[] = [];
    const scored = new Set<string>();
    const chosen = new Set<string>();
    let readouts = 0, calls = 0, inputs = 0, outputs = 0;
    for (const [index, frame] of frames.entries()) {
      const req = record(frame.request);
      const res = record(frame.response);
      const task = text(req.task);
      if (req.method !== method || req.public_hash !== cell.public_hash || res.public_hash !== req.public_hash
        || text(req.request_key) !== res.request_key || res.finish_reason !== 'stop') invalid('FRAME_DRIFT');
      const nIn = integer(frame.input_tokens);
      const nOut = integer(frame.output_tokens);
      if (!nIn || !nOut || nOut !== list(res.output_token_ids).length || nOut > integer(req.max_new_tokens)
        || typeof frame.cache_hit !== 'boolean') invalid('USAGE_INVALID');
      const limit = task === 'state_extract' ? 'state_extract_or_repair' : task === 'readout' ? 'readout' : 'score';
      if (req.max_new_tokens !== record(budget.max_new_tokens)[limit]
        || nIn > integer(record(budget.max_input_tokens_by_call)[limit])
        || nIn + integer(req.max_new_tokens) > integer(budget.context_tokens)) invalid('BUDGET_DRIFT');
      const requestKey = text(req.request_key);
      if (frame.cache_hit) {
        if (!cachedResponses.has(requestKey) || !equal(cachedResponses.get(requestKey), { req, res })) invalid('CACHE_DRIFT');
      } else {
        cachedResponses.set(requestKey, { req, res });
        calls += 1; inputs += nIn; outputs += nOut;
      }
      const body = record(record(JSON.parse(text(record(list(req.messages)[1]).content))).input);
      if (task === 'readout') {
        if (index !== frames.length - 1 || !equal(body.score_ledger, ledger)) invalid('READOUT_LEDGER_DRIFT');
        readouts += 1;
      } else if (task === 'score_single' || task === 'score_pair') {
        const unit = list(body.candidate_fact_documents).map((doc) => text(record(doc).source_id));
        const prefix = list(body.selected_prefix_ids);
        const score = record(JSON.parse(text(res.text)));
        const phase = stableStringify([prefix, unit]);
        if (unit.length !== (task === 'score_pair' ? 2 : 1) || new Set(unit).size !== unit.length
          || unit.some((id) => !facts.includes(id) || prefix.includes(id)) || scored.has(phase)
          || typeof score.score !== 'number' || !Number.isFinite(score.score) || typeof score.notes !== 'string') invalid('SCORE_DRIFT');
        if (task === 'score_single' && prefix.length === 1 && facts.includes(text(prefix[0]))) chosen.add(text(prefix[0]));
        else if (prefix.length !== 0) invalid('SCORE_DRIFT');
        if ((method === 'SET_PAIR') !== (task === 'score_pair') || method === 'UNFILTERED') invalid('SCORE_DRIFT');
        scored.add(phase);
        ledger.push({ unit, task, score: score.score, notes: score.notes });
      } else if (task !== 'state_extract') invalid('FRAME_DRIFT');
    }
    const sequential = method === 'SEQ_ALL_HISTORY' || method === 'COND_PROGRAM';
    if (!sequential && method !== 'SET_PAIR' && method !== 'UNFILTERED') invalid('CELL_DRIFT');
    const expectedScores = method === 'UNFILTERED' ? 0 : method === 'SET_PAIR' ? facts.length * (facts.length - 1) : 2 * facts.length - 1;
    if (readouts !== 1 || ledger.length !== expectedScores || (sequential && chosen.size !== 1)
      || !equal(cell.complete_score_ledger, ledger)) invalid('SCORE_GAP');
    if (calls !== cell.transport_requests || inputs !== cell.replay_input_tokens || outputs !== cell.replay_output_tokens) invalid('USAGE_DRIFT');
    totalCalls += calls; totalInput += inputs; totalOutput += outputs;
  }
  const total = record(summary.shared_campaign_budget);
  if (seen.size !== expected.size || total.unknown_usage !== false || total.calls !== totalCalls
    || total.input_tokens !== totalInput || total.output_tokens !== totalOutput) invalid('CAMPAIGN_DRIFT');
  if (totalCalls > integer(caps.model_requests) || totalInput > integer(caps.input_tokens)
    || totalOutput > integer(caps.generated_tokens)) invalid('BUDGET_EXCEEDED');
  return { cells: seen.size, frames: frameCount, calls: totalCalls, inputTokens: totalInput, outputTokens: totalOutput };
}

/** The pinned D6 document determines the expected units and limits. */
export function readN7ConfirmationScoringPlan(bytes: Uint8Array) {
  try {
    const plan = record(JSON.parse(Buffer.from(bytes).toString('utf8')));
    const units = list(plan.unit_ids).map(text);
    if (plan.schema_version !== 'N7ConfirmationScoringPlan@v1'
      || !units.length || new Set(units).size !== units.length) invalid('CONFIRMATION_PLAN_INVALID');
    return { units, maxInputTokens: integer(plan.max_input_tokens), maxOutputTokens: integer(plan.max_output_tokens) };
  } catch {
    invalid('CONFIRMATION_PLAN_INVALID');
  }
}

export function assertN7ConfirmationScoreLedger(input: {
  plan: ReturnType<typeof readN7ConfirmationScoringPlan>; result: unknown; expectedSource: unknown;
}) {
  const result = record(input.result);
  if (result.schema_version !== 'N7ConfirmationScoredResult@v1') invalid('CONFIRMATION_FORMAT');
  if (!equal(result.source, input.expectedSource)) invalid('CONFIRMATION_SOURCE_DRIFT');
  const remaining = new Set(input.plan.units);

  const scores = new Map<string, number>();
  for (const item of list(result.scores)) {
    const row = record(item);
    const unit = text(row.unit_id);
    if (!remaining.has(unit) || scores.has(unit) || typeof row.score !== 'number' || !Number.isFinite(row.score)) {
      invalid('CONFIRMATION_SCORE_DRIFT');
    }
    scores.set(unit, row.score);
  }
  let inputTokens = 0;
  let outputTokens = 0;
  for (const item of list(result.actual_ledger)) {
    const row = record(item);
    const unit = text(row.unit_id);
    if (row.status !== 'completed') invalid('CONFIRMATION_CELL_INCOMPLETE');
    if (!remaining.delete(unit) || !scores.has(unit) || scores.get(unit) !== row.score) invalid('CONFIRMATION_SCORE_DRIFT');
    const tokensIn = integer(row.input_tokens);
    const tokensOut = integer(row.output_tokens);
    if (!tokensIn || !tokensOut) invalid('USAGE_INVALID');
    inputTokens += tokensIn;
    outputTokens += tokensOut;
  }
  if (remaining.size) invalid('CONFIRMATION_LEDGER_GAP');
  const usage = record(result.usage);
  if (integer(usage.input_tokens) !== inputTokens || integer(usage.output_tokens) !== outputTokens
    || inputTokens > input.plan.maxInputTokens || outputTokens > input.plan.maxOutputTokens) {
    invalid('CONFIRMATION_USAGE_DRIFT');
  }
}
