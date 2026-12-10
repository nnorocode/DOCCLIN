import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';

function fixture(options = {}) {
  const context = {Request, Response, AbortSignal, TextEncoder, Uint8Array, crypto: webcrypto};
  vm.createContext(context);
  const source = readFileSync(new URL('../supabase/functions/resend-test/handler.ts', import.meta.url), 'utf8').replaceAll('export ', '');
  vm.runInContext(ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText, context);
  const calls = [];
  const values = {RESEND_API_KEY: 'fixture-provider-key', RESEND_TEST_TO: 'TEST@example.invalid', ...options.values};
  const handler = context.createEmailTestHandler({
    env: name => values[name],
    authenticate: request => context.bearerMatches(request, 'fixture-service-key'),
    transport: async (url, config) => {
      calls.push({url, config});
      if (options.fail) throw new Error('secret provider detail');
      return options.response ?? Response.json({id: 'fixture-email-id'});
    },
  });
  const invoke = (token = 'fixture-service-key', method = 'POST', body = undefined) => handler(new Request('https://example.invalid', {method, headers: {Authorization: `Bearer ${token}`}, body}));
  return {calls, invoke};
}
test('only the internal service credential can send; GET and app user tokens never reach provider', async () => {
  const f = fixture();
  assert.equal((await f.invoke('app-user-token')).status, 401);
  assert.equal((await f.invoke('fixture-service-key', 'GET')).status, 405);
  assert.equal(f.calls.length, 0);
});
test('missing key, missing recipient and invalid recipient fail closed', async () => {
  for (const values of [{RESEND_API_KEY: ''}, {RESEND_TEST_TO: ''}, {RESEND_TEST_TO: 'bad\r\nrecipient'}]) {
    const f = fixture({values});
    assert.equal((await f.invoke()).status, 503);
    assert.equal(f.calls.length, 0);
  }
});
test('sends only the configured recipient and static template with idempotency; ignores caller content', async () => {
  const f = fixture();
  const result = await f.invoke(undefined, 'POST', JSON.stringify({to: 'attacker@example.invalid', subject: 'untrusted'}));
  assert.deepEqual(await result.json(), {accepted: true, email_id: 'fixture-email-id'});
  const {url, config} = f.calls[0];
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(config.headers.Authorization, 'Bearer fixture-provider-key');
  assert.equal(config.headers['Idempotency-Key'], 'docclin/resend-connection-test-v1');
  const payload = JSON.parse(config.body);
  assert.deepEqual(payload.to, ['test@example.invalid']);
  assert.ok(payload.from.includes('onboarding@resend.dev'));
  assert.ok(!config.body.includes('attacker'));
});
test('provider errors expose neither credentials nor provider text and do not retry', async () => {
  const f = fixture({response: Response.json({message: 'private@example.invalid fixture-provider-key'}, {status: 403})});
  const response = await f.invoke();
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {error: 'provider_rejected', provider_status: 403});
  assert.equal(f.calls.length, 1);
  const failed = fixture({fail: true});
  assert.equal((await failed.invoke()).status, 503);
  assert.equal(failed.calls.length, 1);
});
