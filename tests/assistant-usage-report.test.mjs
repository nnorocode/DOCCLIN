import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeAssistantUsage} from '../scripts/assistant-usage-report.mjs';
const rates = {input: 2, cached: 0.5, output: 10}; // Fictional prices deliberately distinct from production.
const row = (kind, status, input = 1000, cached = 200, output = 100) => ({kind, status, input_tokens: input, cached_tokens: cached, output_tokens: output});
test('separates automatic analyses and chat; cache is a subset of input; reasoning is not counted twice', () => {
  const input = {source: 'synthetic', attempts: [row('chat', 'succeeded'), {...row('insight', 'succeeded', 2000, 0, 300), reasoning_tokens: 250}, row('chat', 'failed', 50, 0, 20)]};
  const result = summarizeAssistantUsage(input, {rates, usdToBrl: 5, monthly: {chat: 300, insight: 30}});
  assert.equal(result.groups.chat.estimatedUsd, 0.003);
  assert.equal(result.groups.chat.projectedMonthlyUsd, 0.0027 * 300);
  assert.equal(result.groups.insight.estimatedUsd, 0.007);
  assert.equal(result.estimatedRecordedUsd, 0.01);
  assert.equal(result.projectedMonthlyBrl, (0.0027 * 300 + 0.007 * 30) * 5);
  assert.equal(result.synthetic, true);
});
test('empty sample and unknown/zero usage do not invent monthly projections', () => {
  const empty = summarizeAssistantUsage({source: 'openai-recorded', attempts: []}, {rates});
  assert.equal(empty.projectedMonthlyUsd, null);
  const zero = summarizeAssistantUsage({source: 'openai-recorded', attempts: [row('chat', 'succeeded', 0, 0, 0)]}, {rates});
  assert.equal(zero.groups.chat.zeroUsageAttempts, 1);
  assert.equal(zero.groups.chat.projectedMonthlyUsd, null);
  assert.equal(summarizeAssistantUsage({source: 'synthetic', attempts: [row('chat', 'succeeded')]}).groups.chat.estimatedUsd, null);
});
test('invalid usage, rates, FX and source are rejected rather than silently corrected', () => {
  for (const attempt of [row('chat', 'succeeded', -1), row('chat', 'succeeded', 10, 20), row('chat', 'succeeded', 1.5), row('other', 'succeeded'), row('chat', 'running')]) assert.throws(() => summarizeAssistantUsage({source: 'synthetic', attempts: [attempt]}, {rates}));
  assert.throws(() => summarizeAssistantUsage({source: 'unspecified', attempts: []}));
  assert.throws(() => summarizeAssistantUsage({source: 'synthetic', attempts: []}, {rates: {...rates, input: NaN}}));
  assert.throws(() => summarizeAssistantUsage({source: 'synthetic', attempts: []}, {usdToBrl: 0}));
});
