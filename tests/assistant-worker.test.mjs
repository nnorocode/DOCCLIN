import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function fixture(options = {}) {
  let handler;
  const calls = [], completions = [], logs = [];
  const secret = 'x'.repeat(64);
  const context = {
    Request, Response, JSON,
    Deno: {serve: fn => {handler = fn;}, env: {get: name => name === 'ASSISTANT_WORKER_SECRET' ? secret : 'fake-key'}},
    ready: () => !options.disabled,
    secretMatches: async (a, b) => a === b,
    service: () => ({}),
    rpc: async (_db, name, args) => {
      calls.push(name);
      if (name === 'claim_assistant_jobs') return options.empty ? [] : [{business_id: 'fixture-business', id: 'fixture-job', attempt: 1}];
      if (name === 'assistant_context') return {finance: {receivableCents: 100}};
      completions.push(args);
      if (options.alwaysFailPersistence || options.firstPersistenceFails && completions.length === 1) throw new Error('secret database detail');
    },
    generateAnswer: async () => {calls.push('provider'); return {result: {cards: []}, usage: {input_tokens: 50, output_tokens: 20}, error: null};},
    console: {warn: value => logs.push(value)},
  };
  vm.createContext(context);
  const source = readFileSync(new URL('../supabase/functions/assistant-worker/index.ts', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
  vm.runInContext(ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText, context);
  return {calls, completions, logs, invoke: (token = secret) => handler(new Request('https://example.invalid', {method: 'POST', headers: {'x-assistant-secret': token}}))};
}
test('worker denies wrong secret and disabled integration before touching DB or provider', async () => {
  const denied = fixture(); assert.equal((await denied.invoke('wrong')).status, 401); assert.equal(denied.calls.length, 0);
  const disabled = fixture({disabled: true}); assert.equal((await disabled.invoke()).status, 503); assert.equal(disabled.calls.length, 0);
});
test('empty queue never calls model', async () => {
  const f = fixture({empty: true}); assert.equal((await f.invoke()).status, 200); assert.deepEqual(f.calls, ['claim_assistant_jobs']);
});
test('persistence retry does not repeat model call and preserves the same usage', async () => {
  const f = fixture({firstPersistenceFails: true}); assert.equal((await f.invoke()).status, 200);
  assert.equal(f.calls.filter(call => call === 'provider').length, 1); assert.equal(f.completions.length, 2);
  assert.equal(f.completions[0], f.completions[1]); assert.equal(f.completions[1].usage.input_tokens, 50);
});
test('final persistence failure logs only safe counters without business IDs or content', async () => {
  const f = fixture({alwaysFailPersistence: true}); assert.equal((await f.invoke()).status, 503);
  assert.equal(f.calls.filter(call => call === 'provider').length, 1);
  assert.deepEqual(JSON.parse(f.logs[0]), {event: 'assistant_usage_unpersisted', kind: 'insight', input_tokens: 50, output_tokens: 20});
});
