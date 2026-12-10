import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHmac, webcrypto} from 'node:crypto';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';

const source = readFileSync(new URL('../supabase/functions/whatsapp-webhook/handler.ts', import.meta.url), 'utf8');
function fixture(options = {}) {
  const context = {Request, Response, URL, TextEncoder, TextDecoder, Uint8Array, crypto: webcrypto};
  vm.createContext(context);
  vm.runInContext(ts.transpileModule(source.replace('export function', 'function'), {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText, context);
  const stored = new Map();
  const handler = context.createHandler({env: name => options.missing ? undefined : ({META_APP_SECRET: 'fixture-secret', WHATSAPP_VERIFY_TOKEN: 'fixture-verify'})[name], persist: async (hash, payload) => {
    if (options.storageFailure) throw new Error('sensitive database detail');
    stored.set(hash, payload);
  }});
  return {handler, stored};
}
const event = JSON.stringify({object: 'whatsapp_business_account', entry: [{id: 'test-waba', changes: [{field: 'messages', value: {statuses: [{id: 'fictional-id', status: 'failed', errors: [{code: 130497}]}]}}]}]});
function request(body = event, signedBody = body) {
  return new Request('https://example.invalid', {method: 'POST', headers: {'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'fixture-secret').update(signedBody).digest('hex')}, body});
}
test('verification accepts exact token and echoes only challenge; wrong token and mode rejected', async () => {
  const {handler} = fixture();
  const base = 'https://example.invalid?hub.mode=subscribe&hub.challenge=123&hub.verify_token=';
  const response = await handler(new Request(base + 'fixture-verify'));
  assert.equal(response.status, 200); assert.equal(await response.text(), '123');
  assert.equal((await handler(new Request(base + 'wrong'))).status, 403);
  assert.equal((await handler(new Request(base.replace('subscribe', 'other') + 'fixture-verify'))).status, 403);
});
test('unsigned and altered requests cannot persist events', async () => {
  const {handler, stored} = fixture();
  assert.equal((await handler(new Request('https://example.invalid', {method: 'POST', body: event}))).status, 401);
  assert.equal((await handler(request(event + ' ', event))).status, 401);
  assert.equal(stored.size, 0);
});
test('valid events are persisted before success; exact redeliveries have the same dedup key', async () => {
  const {handler, stored} = fixture();
  for (let i = 0; i < 2; i++) assert.equal((await handler(request())).status, 200);
  assert.equal(stored.size, 1);
  assert.deepEqual(JSON.parse(JSON.stringify([...stored.values()][0])), JSON.parse(event));
});
test('storage failures request retry without exposing internals; missing secrets fail closed', async () => {
  const failed = await fixture({storageFailure: true}).handler(request());
  assert.equal(failed.status, 503); assert.equal(await failed.text(), 'Persistence unavailable');
  assert.equal((await fixture({missing: true}).handler(request())).status, 503);
});
test('invalid JSON, invalid event and excessive bodies never persist', async () => {
  const {handler, stored} = fixture();
  for (const value of ['{', 'null', '{}', JSON.stringify({object: 'other', entry: []})]) assert.equal((await handler(request(value))).status, 400);
  assert.equal((await handler(request('x'.repeat(1024 * 1024 + 1)))).status, 413);
  assert.equal(stored.size, 0);
});
test('inbox migration denies browser roles and deduplicates service inserts', async () => {
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await db.exec(readFileSync(new URL('../supabase/migrations/20261028041057_whatsapp_webhook_inbox.sql', import.meta.url), 'utf8'));
    for (const role of ['anon', 'authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query('select * from public.whatsapp_webhook_inbox'), /permission denied/);
      await assert.rejects(db.query('insert into public.whatsapp_webhook_inbox(payload_hash,payload) values($1,$2)', ['a'.repeat(64), event]), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    for (let i = 0; i < 2; i++) await db.query('insert into public.whatsapp_webhook_inbox(payload_hash,payload) values($1,$2) on conflict(payload_hash) do nothing', ['a'.repeat(64), event]);
    assert.equal((await db.query('select count(*)::int as n from public.whatsapp_webhook_inbox')).rows[0].n, 1);
  } finally { await db.close(); }
});
