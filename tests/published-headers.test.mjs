import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve: (name, context, next) => next(name === './lib/security-headers' ? `${name}.ts` : name === 'next/server' ? 'next/server.js' : name, context) });
const { NextRequest } = await import('next/server.js');
const { middleware } = await import('../middleware.ts');
const ask = (path, headers = {}, protocol = 'http') => middleware(new NextRequest(`${protocol}://docclin.test${path}`, { headers }));

test('página pública envia proteções e obriga HTTPS atrás do proxy', () => {
  assert.equal(ask('/privacidade').headers.get('strict-transport-security'), null);
  const secure = ask('/privacidade', { 'x-forwarded-proto': 'https', 'content-security-policy': "script-src *" });
  assert.match(secure.headers.get('strict-transport-security'), /max-age=31536000/);
  assert.equal(secure.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(secure.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(secure.headers.get('cache-control'), /no-store/);
  const policy = secure.headers.get('content-security-policy');
  assert.match(policy, /script-src 'self' 'nonce-[^']+'/);
  assert.doesNotMatch(policy, /unsafe-eval|script-src \*/);
  assert.match(ask('/', {}, 'https').headers.get('strict-transport-security'), /max-age/);
});

test('telas de laboratório não ficam no site publicado; imagens da pasta continuam', () => {
  for (const path of ['/laboratorio', '/laboratorio/', '/laboratorio/anatomia']) assert.equal(ask(path).status, 404, path);
  for (const path of ['/inicio', '/laboratorio/dente.png', '/laboratorios']) assert.equal(ask(path).status, 200, path);
});

test('a política só libera o antirrobô quando a chave existe', () => {
  assert.doesNotMatch(ask('/entrar').headers.get('content-security-policy'), /challenges\.cloudflare/);
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = 'ficticia';
  try { assert.match(ask('/entrar').headers.get('content-security-policy'), /frame-src [^;]*challenges\.cloudflare\.com/); }
  finally { delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY; }
});
