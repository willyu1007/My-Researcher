import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { assertN7ScoreLedger } from './n7-score-ledger.js';

test('result adoption reconciles raw scores, final readout, complete cells and actual usage', () => {
  const budget = { g1_case_ids: ['one'], g1_cells_per_case: ['SET_PAIR.B0_ORDINARY'], context_tokens: 20,
    hard_caps: { model_requests: 3, input_tokens: 30, generated_tokens: 9 },
    max_new_tokens: { score: 3, readout: 3 }, max_input_tokens_by_call: { score: 10, readout: 10 } };
  const fixtures = { cases: [{ instance_id: 'one', public_input: {
    documents: ['A', 'B'].map((source_id) => ({ source_id, kind: 'fact' })),
  } }] };
  const ledger = [['A', 'B'], ['B', 'A']].map((unit) => ({ unit, task: 'score_pair', score: 8, notes: 'trace' }));
  const frame = (task: string, unit: string[], index: number) => ({
    instance_id: 'one', arm: 'SET_PAIR.B0_ORDINARY', input_tokens: 10, output_tokens: 3, cache_hit: false,
    request: { method: 'SET_PAIR', task, public_hash: 'public', request_key: String(index), max_new_tokens: 3,
      messages: [{}, { content: JSON.stringify({ input: {
        candidate_fact_documents: unit.map((source_id) => ({ source_id })), selected_prefix_ids: [],
        score_ledger: task === 'readout' ? ledger : [],
      } }) }] },
    response: { request_key: String(index), public_hash: 'public', finish_reason: 'stop',
      output_token_ids: [1, 2, 3], text: JSON.stringify({ score: 8, notes: 'trace' }) },
  });
  const frames = [frame('score_pair', ['A', 'B'], 0), frame('score_pair', ['B', 'A'], 1), frame('readout', [], 2)];
  const summary = { schema_version: 'N2RExecutableConsumerReplayR62', transport_frames: 3,
    shared_campaign_budget: { unknown_usage: false, calls: 3, input_tokens: 30, output_tokens: 9 },
    cells: [{ instance_id: 'one', method: 'SET_PAIR', state_arm: 'B0_ORDINARY', status: 'completed',
      unknown_output_usage: false, public_hash: 'public', complete_score_ledger: ledger,
      transport_requests: 3, replay_input_tokens: 30, replay_output_tokens: 9 }] };
  const verify = (rows = frames, report = summary) => assertN7ScoreLedger({
    contract: { budget }, fixtures, summary: report, trace: gzipSync(rows.map((row) => JSON.stringify(row)).join('\n')),
  });
  assert.deepEqual(verify(), { cells: 1, frames: 3, calls: 3, inputTokens: 30, outputTokens: 9 });
  assert.throws(() => verify(frames.slice(1)), /FRAME_GAP/);
  const changedScore = structuredClone(frames);
  changedScore[0]!.response.text = '{"score":9,"notes":"trace"}';
  assert.throws(() => verify(changedScore), /READOUT_LEDGER_DRIFT/);
  const changedUsage = structuredClone(frames);
  changedUsage[0]!.output_tokens = 2;
  assert.throws(() => verify(changedUsage), /USAGE_INVALID/);
  const cacheWithoutSource = structuredClone(frames);
  cacheWithoutSource[0]!.cache_hit = true;
  assert.throws(() => verify(cacheWithoutSource), /CACHE_DRIFT/);
  assert.throws(() => verify(frames, { ...summary, cells: [{ ...summary.cells[0]!, status: 'incomplete' }] }), /CELL_INCOMPLETE/);
});
