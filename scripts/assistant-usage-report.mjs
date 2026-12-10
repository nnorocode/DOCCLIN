// Offline only. Reads a numeric export; no credentials, network or provider SDK.
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';

function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid non-negative integer: ${name}`);
  return value;
}
function price(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`Invalid rate: ${name}`);
  return value;
}
export function summarizeAssistantUsage(input, options = {}) {
  if (!input || !['synthetic', 'openai-recorded'].includes(input.source) || !Array.isArray(input.attempts)) throw new Error('Expected {source: synthetic|openai-recorded, attempts: [...]}');
  const rates = options.rates ?? null;
  if (rates) for (const name of ['input', 'cached', 'output']) price(rates[name], name);
  const fx = options.usdToBrl ?? null;
  if (fx !== null && (typeof fx !== 'number' || !Number.isFinite(fx) || fx <= 0)) throw new Error('Invalid USD/BRL rate');
  const estimate = (i, c, o) => rates ? ((i - c) * rates.input + c * rates.cached + o * rates.output) / 1_000_000 : null;
  const groups = {};
  for (const kind of ['chat', 'insight']) groups[kind] = {attempts: 0, successes: 0, failures: 0, zeroUsageAttempts: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, successfulTokens: {input: 0, cached: 0, output: 0}};
  for (const row of input.attempts) {
    if (!row || !['chat', 'insight'].includes(row.kind) || !['succeeded', 'failed'].includes(row.status)) throw new Error('Invalid attempt kind/status');
    const i = count(row.input_tokens, 'input_tokens'), c = count(row.cached_tokens, 'cached_tokens'), o = count(row.output_tokens, 'output_tokens');
    if (c > i) throw new Error('Cached input exceeds total input');
    const g = groups[row.kind];
    g.attempts++; g[row.status === 'succeeded' ? 'successes' : 'failures']++;
    if (i + o === 0) g.zeroUsageAttempts++;
    g.inputTokens += i; g.cachedTokens += c; g.outputTokens += o;
    if (row.status === 'succeeded') { g.successfulTokens.input += i; g.successfulTokens.cached += c; g.successfulTokens.output += o; }
  }
  for (const [kind, g] of Object.entries(groups)) {
    g.estimatedUsd = estimate(g.inputTokens, g.cachedTokens, g.outputTokens);
    const planned = options.monthly?.[kind] ?? (kind === 'chat' ? 300 : 30);
    count(planned, `monthly.${kind}`);
    g.plannedMonthlySuccesses = planned;
    // No extrapolation when a success has missing/zero usage. Zero is not proof of free usage.
    const successWithoutUsage = input.attempts.some(row => row.kind === kind && row.status === 'succeeded' && row.input_tokens + row.output_tokens === 0);
    g.projectedMonthlyUsd = g.successes && !successWithoutUsage && rates ? estimate(g.successfulTokens.input, g.successfulTokens.cached, g.successfulTokens.output) * planned / g.successes : null;
    g.projectedMonthlyBrl = g.projectedMonthlyUsd !== null && fx !== null ? g.projectedMonthlyUsd * fx : null;
    delete g.successfulTokens;
  }
  const totalUsd = rates ? Object.values(groups).reduce((sum, g) => sum + g.estimatedUsd, 0) : null;
  const monthlyValues = Object.values(groups).map(g => g.plannedMonthlySuccesses === 0 ? 0 : g.projectedMonthlyUsd);
  const projectedMonthlyUsd = monthlyValues.every(v => v !== null) ? monthlyValues.reduce((sum, v) => sum + v, 0) : null;
  return {
    source: input.source,
    synthetic: input.source === 'synthetic',
    pricing: rates ? {currency: 'USD', perMillionTokens: rates, usdToBrl: fx} : null,
    groups,
    estimatedRecordedUsd: totalUsd,
    projectedMonthlyUsd,
    projectedMonthlyBrl: projectedMonthlyUsd !== null && fx !== null ? projectedMonthlyUsd * fx : null,
    limitations: [
      ...(input.source === 'synthetic' ? ['SYNTHETIC EXAMPLE: no real model usage or quality measurement.'] : []),
      'Estimated cost of recorded tokens only; reconcile unknown/missing usage with OpenAI billing.',
      'Output tokens already include reasoning tokens: never add reasoning again.',
      'Monthly projection assumes the sampled successful usage; excludes future retries, taxes, FX fees and price changes.',
      'Provider/model quality and actual token consumption require a live model test.',
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {values} = parseArgs({options: {input: {type: 'string'}, 'input-rate': {type: 'string'}, 'cached-rate': {type: 'string'}, 'output-rate': {type: 'string'}, 'usd-brl': {type: 'string'}, 'monthly-chat': {type: 'string'}, 'monthly-insights': {type: 'string'}, help: {type: 'boolean'}}});
    if (values.help) console.log('Offline: node scripts/assistant-usage-report.mjs --input export.json [--input-rate USD_PER_MILLION --cached-rate USD_PER_MILLION --output-rate USD_PER_MILLION] [--usd-brl RATE] [--monthly-chat 300 --monthly-insights 30]');
    else {
      if (!values.input) throw new Error('--input is required');
      const rateValues = ['input-rate', 'cached-rate', 'output-rate'].map(name => values[name]);
      if (rateValues.some(v => v !== undefined) && rateValues.some(v => v === undefined)) throw new Error('Supply all three token rates or none');
      const result = summarizeAssistantUsage(JSON.parse(readFileSync(values.input, 'utf8')), {
        rates: rateValues[0] !== undefined ? {input: Number(rateValues[0]), cached: Number(rateValues[1]), output: Number(rateValues[2])} : null,
        usdToBrl: values['usd-brl'] === undefined ? null : Number(values['usd-brl']),
        monthly: {chat: Number(values['monthly-chat'] ?? 300), insight: Number(values['monthly-insights'] ?? 30)},
      });
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) { console.error(error instanceof Error ? error.message : 'Invalid report'); process.exitCode = 1; }
}
