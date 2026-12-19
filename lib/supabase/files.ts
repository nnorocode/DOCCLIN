import { checkCapacity } from './capacity';
import { getSupabase } from './client';
import type { ModuleId } from '../access-control';

const marker = 'docclin-storage://app-files/';
const supported = /^data:(application\/pdf|image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;
const loaded = new Map<string, Promise<string>>();

async function visit(value: unknown, transform: (value: string) => Promise<string>): Promise<unknown> {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return Promise.all(value.map(item => visit(item,transform)));
  if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key,item]) => [key,await visit(item,transform)])));
  return value;
}

// Resolve private files back into the exact data URLs consumed by existing previews.
export async function resolveFiles<T>(value: T, businessId: string): Promise<T> {
  return await visit(value, async item => {
    if (!item.startsWith(marker)) return item;
    const path = item.slice(marker.length);
    if (!path.startsWith(businessId + '/')) throw new Error('Arquivo de outra empresa.');
    const db = getSupabase();
    if (!db) throw new Error('Supabase ainda não configurado.');
    const cacheKey = `${businessId}:${path}`;
    if (!loaded.has(cacheKey)) loaded.set(cacheKey,(async () => {
      const { data,error } = await db.storage.from('app-files').download(path);
      if (error || !data) throw new Error('Não foi possível carregar um arquivo privado.');
      return await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onerror=()=>reject(new Error('Falha ao ler arquivo.')); reader.onload=()=>resolve(String(reader.result)); reader.readAsDataURL(data); });
    })());
    try { return await loaded.get(cacheKey)!; } catch (error) { loaded.delete(cacheKey); throw error; }
  }) as T;
}

export function clearFileCache() { loaded.clear(); }

export async function storeFiles<T>(value: T, businessId: string, module: ModuleId): Promise<T> {
  return await visit(value, async item => {
    const match = supported.exec(item);
    if (!match) return item;
    const bytes = Uint8Array.from(atob(match[3]),char=>char.charCodeAt(0));
    if (bytes.length > 10*1024*1024) throw new Error('O arquivo deve ter até 10 MB.');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const hash = Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
    const suffix: Record<string,string> = {'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
    const path = `${businessId}/${module}/${hash}.${suffix[match[1]]}`;
    const db = getSupabase();
    if (!db) throw new Error('Supabase ainda não configurado.');
    const cacheKey = businessId+":"+path;
    if (loaded.has(cacheKey) && await loaded.get(cacheKey) === item) return marker+path;
    try { await checkCapacity(businessId,"Arquivos",bytes.length); }
    catch (cause) {
      // Existing content-addressed objects need no new space.
      const {data} = await db.storage.from('app-files').exists(path);
      if (!data) throw cause;
      return marker+path;
    }
    const {error} = await db.storage.from('app-files').upload(path,bytes,{contentType:match[1],upsert:false});
    if (error && error.message !== 'The resource already exists') await checkCapacity(businessId,"Arquivos",bytes.length);
    if (error && error.message !== 'The resource already exists') throw new Error(`Não foi possível salvar o arquivo: ${error.message}`);
    loaded.set(`${businessId}:${path}`,Promise.resolve(item));
    return marker+path;
  }) as T;
}
