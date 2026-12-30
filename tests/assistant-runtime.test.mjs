import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';
function fixture(values = {}) {
  const context = {Request, Response, TextEncoder, TextDecoder, Uint8Array, URL, crypto: webcrypto, Deno: {env: {get: name => values[name]}}};
  vm.createContext(context);
  const source = readFileSync(new URL('../supabase/functions/_shared/assistant-runtime.ts', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replaceAll('export ', '');
  vm.runInContext(ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText + '\nglobalThis.runtime = {body,cors,ready,secretMatches};', context);
  return context.runtime;
}
test('real runtime allowlists exact origins and keeps integration disabled without explicit key and flag', () => {
  const r = fixture({APP_ORIGINS: 'http://127.0.0.1:3000, https://preview.example.invalid'});
  assert.equal(r.ready(), false);
  assert.equal(r.cors(new Request('https://edge.invalid', {headers: {Origin: 'https://preview.example.invalid'}}))['Access-Control-Allow-Origin'], 'https://preview.example.invalid');
  assert.throws(() => r.cors(new Request('https://edge.invalid', {headers: {Origin: 'https://preview.example.invalid.attacker.invalid'}})));
  assert.equal(fixture({ASSISTANT_ENABLED: 'true'}).ready(), false);
  assert.equal(fixture({OPENAI_API_KEY: 'fake', ASSISTANT_ENABLED: 'false'}).ready(), false);
  assert.equal(fixture({OPENAI_API_KEY: 'fake', ASSISTANT_ENABLED: 'true'}).ready(), true);
});
test('bounded parser rejects oversized and malformed bodies regardless of content-length', async () => {
  const r = fixture();
  assert.equal((await r.body(new Request('https://example.invalid', {method: 'POST', body: '{"action":"status"}'}))).action, 'status');
  await assert.rejects(r.body(new Request('https://example.invalid', {method: 'POST', body: 'x'.repeat(12001)})));
  await assert.rejects(r.body(new Request('https://example.invalid', {method: 'POST', body: '{'})));
});
test('secret digest comparison accepts only the same secret', async () => {
  const r = fixture(); assert.equal(await r.secretMatches('x'.repeat(64), 'x'.repeat(64)), true); assert.equal(await r.secretMatches('y'.repeat(64), 'x'.repeat(64)), false);
});
test('O domínio do DOCCLIN acompanha a homologação sem liberar outras origens', () => {
  const runtime=fixture({APP_ORIGINS:'https://docclin-teste.onrender.com'});
  const request=origin=>new Request('https://edge.invalid',{headers:{origin}});
  const site='https://docclin.nnorocode.com';
  assert.equal(runtime.cors(request(site))['Access-Control-Allow-Origin'],site);
  assert.throws(()=>runtime.cors(request(site+'.invalid')));
  assert.throws(()=>fixture().cors(request(site)));
});
