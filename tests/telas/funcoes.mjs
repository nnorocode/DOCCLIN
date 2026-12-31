import { readFile } from 'node:fs/promises';
import ts from 'typescript';

/** Carrega o código real de uma função do Supabase. Só o Deno, as chaves e a rede externa são trocados. */
export async function edgeFunction(name, env, fetch = async () => { throw new Error('Rede externa bloqueada no teste'); }) {
  const file = new URL(`../../supabase/functions/${name}/index.ts`, import.meta.url);
  const source = (await readFile(file, 'utf8'))
    .replace(/from\s+["']npm:(@supabase\/supabase-js)@[^"']+["']/g, () => `from "${import.meta.resolve('@supabase/supabase-js')}"`)
    .replace(/from\s+["'](\.[^"']+)["']/g, (_, path) => `from "${new URL(path, file).href}"`);
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const slot = Symbol.for(`docclin.teste.${name}.${Math.random()}`);
  let handler;
  globalThis[slot] = { fetch, Deno: { env: { get: key => env[key] }, serve: run => { handler = run; } } };
  await import('data:text/javascript;base64,' + Buffer.from(`const {Deno,fetch}=globalThis[Symbol.for(${JSON.stringify(Symbol.keyFor(slot))})];\n${code}`).toString('base64'));
  delete globalThis[slot];
  return handler;
}
