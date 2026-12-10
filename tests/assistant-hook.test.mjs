import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

// State harness for request/refresh orchestration, not a substitute for UI rendering.
function fixture({refreshFails = false, uncertainFirst = false} = {}) {
  const states = [], refs = [], effects = [], calls = [];
  let stateIndex = 0, refIndex = 0, asked = 0;
  const db = {
    rpc: async () => { if (refreshFails) throw new Error('offline'); return {data: {enabled: true}, error: null}; },
    functions: {invoke: async (_name, {body}) => {
      calls.push(body);
      if (body.action === 'status') return {data: {status: {enabled: true}, history: []}};
      asked++;
      if (uncertainFirst && asked === 1) return {error: {context: {status: 503, json: async () => ({error: 'incerto'})}}};
      return {data: {status: 'succeeded', answer: 'Resposta já persistida.'}, error: null};
    }},
  };
  const context = {
    crypto: webcrypto, Date, getSupabase: () => db,
    useState: initial => {const i = stateIndex++; if (!(i in states)) states[i] = initial; return [states[i], value => {states[i] = typeof value === 'function' ? value(states[i]) : value;}];},
    useRef: initial => {const i = refIndex++; return refs[i] ??= {current: initial};},
    useCallback: fn => fn,
    useEffect: fn => effects.push(fn),
  };
  vm.createContext(context);
  const source = readFileSync(new URL('../lib/use-assistant.ts', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replaceAll('export ', '');
  vm.runInContext(ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText, context);
  const hook = context.useAssistant('test-business', 'test-user');
  effects.forEach(fn => fn());
  return {hook, states, calls};
}
test('successful chat remains successful and visible when history refresh fails', async () => {
  const f = fixture({refreshFails: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await f.hook.ask('Qual a receita?'), true);
  assert.equal(f.states[0].history.length, 1);
  assert.equal(f.states[0].history[0].answer, 'Resposta já persistida.');
  assert.match(f.states[1].message, /Resposta recebida e salva/);
  assert.equal(f.calls.filter(call => call.action === 'chat').length, 1);
});
test('uncertain transport outcome preserves request identity for an explicit retry', async () => {
  const f = fixture({uncertainFirst: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await f.hook.ask('Receitas?'), false);
  assert.equal(await f.hook.ask('Receitas?'), true);
  const sent = f.calls.filter(call => call.action === 'chat');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].requestId, sent[1].requestId);
});
