import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Aplica TODAS as migrações, na ordem do Supabase. Os testes que usam esta base
// enxergam gatilhos, permissões e limites juntos, como no ambiente publicado.
// Só os serviços externos (cron, rede, cofre) são substituídos por funções inertes.
const platform = `
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',encrypted_password text,
 email_confirmed_at timestamptz,invited_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
create table auth.identities(user_id uuid,provider text,primary key(user_id,provider));
create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz default now(),updated_at timestamptz,
 refreshed_at timestamp,user_agent text,ip inet,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,created_at timestamptz default now(),unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;grant select,insert,update,delete on storage.objects to authenticated;grant select on storage.buckets to authenticated;
create publication supabase_realtime;
create schema extensions;
create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
create schema net;create function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 1) returns bigint language sql as $$select 1::bigint$$;
create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
create function vault.create_secret(secret text,name text default null,description text default '') returns uuid language sql as $$insert into vault.decrypted_secrets values(name,secret) returning gen_random_uuid()$$;
create function public.rls_auto_enable() returns void language sql as $$select$$;`;

/** Mesmo formato de emptyClinicalRecord em lib/clinical-records.ts. */
export const clinicalRecord = (patientId, patientName) => ({ patientId, patientName, allergies: [], conditions: [], medicines: [], anamnesis: '', complementaryForm: '', planTitle: '', planEndDate: '', encounters: [], steps: [], documents: [], dentalNotes: {}, dentalSurfaces: {}, facialNotes: {}, mappedTeeth: [], mappedRegions: [], coverage: { kind: 'Particular', insurer: '', category: '', authorization: '' } });

export async function fullDatabaseFixture({ plan = 'pro' } = {}) {
  const db = new PGlite();
  await db.exec(platform);
  const folder = new URL('../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(folder)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = (await readFile(new URL(file, folder), 'utf8')).replace(/^create extension.*$/gim, '');
    try { await db.exec(sql); } catch (cause) { throw new Error(`Migração ${file}: ${cause.message}`, { cause }); }
  }
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const asUser = id => db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`);
  const addUser = async name => {
    const id = randomUUID();
    await db.exec('reset role');
    await db.query("insert into auth.users(id,email,encrypted_password,email_confirmed_at,invited_at) values($1,$2,'fixture',now(),now())", [id, `${name}@example.invalid`]);
    return id;
  };
  const createBusiness = async name => {
    const owner = await addUser(name);
    await asUser(owner);
    const { id } = await one('select public.create_owned_business($1,$2) as id', [name, name]);
    await db.exec('reset role');
    await db.query("update public.businesses set status='approved',plan=$2 where id=$1", [id, plan]);
    return { id, owner };
  };
  const main = await createBusiness('clinica');
  const other = await createBusiness('outra');
  // Percorre o convite real, para que cada perfil receba as permissões padrão do banco.
  const invite = async role => {
    const id = await addUser(role);
    await db.query('select public.register_invited_member($1,$2,$3,$4,$5,$6)', [main.id, id, role, `${role}@example.invalid`, role, main.owner]);
    await asUser(id);
    const { info } = await one('select public.clinic_invitation() as info');
    await one('select public.clinic_invitation($1) as ok', [info.id]);
    return id;
  };
  const users = { owner: main.owner, admin: await invite('admin'), dentist: await invite('employee'), reception: await invite('reception') };
  await asUser(users.owner);

  const version = async key => (await one('select version from public.business_state where business_id=$1 and state_key=$2', [main.id, key]))?.version ?? 0;
  return {
    db, one, asUser, users, business: main.id, other,
    /** Grava como a tela grava: pela RPC, com a versão atual. */
    write: async (key, value) => one('select public.write_business_state($1,$2,$3,$4) as result', [main.id, key, JSON.stringify(value), await version(key)]),
    /** Leitura administrativa para conferir o destino, sem filtro de perfil. */
    stored: async key => {
      const role = (await one("select current_user as role")).role;
      await db.exec('reset role');
      const row = await one('select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2', [main.id, key]);
      if (role === 'authenticated') await db.exec('set role authenticated');
      return row?.value ?? null;
    },
    /** Leitura com as regras de acesso do usuário atual. */
    visible: async key => (await one('select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2', [main.id, key]))?.value ?? null,
    ledger: async () => {
      await db.exec('reset role');
      const { rows } = await db.query('select id,source,amount_cents::int as cents,data,version from public.financial_transactions where business_id=$1 order by id', [main.id]);
      await db.exec('set role authenticated');
      return rows;
    },
  };
}
