import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { startBackend, password } from './backend.mjs';

/** Abre o sistema em um navegador, ligado ao banco de teste. Nada sai desta máquina. */
export async function startScreens({ port = 3950, plan } = {}) {
  const backend = await startBackend({ plan });
  const base = `http://127.0.0.1:${port}`;
  backend.functions.env.APP_ORIGIN = base;
  const app = spawn('node_modules/.bin/vinext', ['dev', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: new URL('../../', import.meta.url), detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DOCCLIN_RUNTIME: 'node', NEXT_PUBLIC_SUPABASE_URL: backend.url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_teste' },
  });
  let log = ''; for (const stream of [app.stdout, app.stderr]) stream.on('data', data => { log += data; });
  const stop = async () => { try { process.kill(-app.pid); } catch { /* Já encerrado. */ } await backend.close(); };
  let browser;
  try {
    for (let attempt = 0; ; attempt++) {
      if (app.exitCode !== null || attempt > 120) throw new Error(`O sistema não iniciou:\n${log.slice(-2000)}`);
      if (await fetch(`${base}/entrar`).then(response => response.ok, () => false)) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    browser = await chromium.launch(process.env.DOCCLIN_CHROME ? { executablePath: process.env.DOCCLIN_CHROME } : {});
  } catch (error) { await stop(); throw error; }
  /** Página sem login, como a de quem abre o link de um e-mail. */
  const visit = async (path = '/entrar') => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'pt-BR', timezoneId: 'America/Manaus' });
    // Só o sistema e o banco de teste podem ser acessados.
    await context.route(url => url.hostname !== '127.0.0.1', route => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.problems = [];
    page.on('pageerror', error => page.problems.push(error.message));
    await page.goto(new URL(path, base).href, { waitUntil: 'networkidle' });
    return page;
  };
  const signIn = async (role, secret = password) => {
    const page = await visit();
    await page.locator('input[type=email]').fill(backend.emails[role] ?? role);
    await page.locator('input[type=password]').fill(secret);
    await page.locator('button[type=submit]').click();
    await page.waitForURL('**/inicio');
    await page.getByRole('button', { name: 'Início', exact: true }).first().waitFor();
    return page;
  };
  return { backend, base, visit, signIn, close: async () => { await browser.close(); await stop(); } };
}
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
