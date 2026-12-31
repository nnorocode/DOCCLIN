import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteStorage } from '../lib/remote-storage.ts';
import { storageModule } from '../lib/storage-contract.ts';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('hydration uses remote data and never seeds demo clients', async () => {
  const writes=[];
  const store=new RemoteStorage({load:async()=>[{state_key:'gest-stock-records',value:'[["real"]]',version:3}],write:async(...args)=>{writes.push(args);}},()=>{});
  await store.hydrate();
  assert.equal(store.getItem('gest-clients'),'[]');
  assert.equal(store.getItem('gest-stock-records'),'[["real"]]');
  assert.equal(writes.length,0);
});

test('writes serialize versions and tombstones cannot resurrect deleted state', async () => {
  const writes=[];
  const store=new RemoteStorage({load:async()=>[],write:async(key,module,value,version)=>{writes.push({value,version});return {state_key:key,value,version:version+1};}},()=>{});
  await store.hydrate();
  store.setItem('gest-clients','[{"id":"one"}]');
  store.setItem('gest-clients','[{"id":"two"}]');
  store.setItem('gest-clients',null);
  await store.flush();
  assert.deepEqual(writes.map(item=>item.version),[0,1,2]);
  assert.equal(store.getItem('gest-clients'),null);
});

test('conflicts fail the save and never silently overwrite another session', async () => {
  let errors=0;
  const store=new RemoteStorage({load:async()=>[],write:async()=>{throw new Error('concurrent change');}},()=>errors++);
  await store.hydrate();store.setItem('gest-clients','[]');
  await assert.rejects(store.flush(),/concurrent change/);
  assert.equal(errors,1);
});

test('business and user switches discard the in-memory business cache', async () => {
  const store=new RemoteStorage({load:async()=>[{state_key:'gest-clients',value:'[{"id":"private"}]',version:1}],write:async()=>{}},()=>{});
  await store.hydrate();store.close();
  assert.deepEqual(store.keys(),[]);
  assert.throws(()=>store.setItem('gest-clients','[]'),/encerrada/);
});

test('storage contracts preserve permission boundaries and local device identity', () => {
  assert.equal(storageModule('state:Financeiro:transactions'),'finance');
  assert.equal(storageModule('state:Atendimento:messages'),'support');
  assert.equal(storageModule('gest-lab-anatomy-material-links'),'catalog');
  assert.equal(storageModule('gest-clock-device'),undefined);
  assert.equal(storageModule('clinical-message-draft'),undefined);
});

test('database enforces company isolation, key permissions, versioning and audit', async () => {
  const db = new PGlite();
  const owner='30000000-0000-0000-0000-000000000001';
  const other='30000000-0000-0000-0000-000000000002';
  const staff='30000000-0000-0000-0000-000000000003';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      create function public.rls_auto_enable() returns void language sql as $$select$$;
      insert into auth.users values('${owner}','owner@test.invalid'),('${other}','other@test.invalid'),('${staff}','staff@test.invalid');`);
    for (const file of ['202609290001_access_foundation.sql','202609300001_clinical_records.sql','20261014011317_business_state_persistence.sql']) await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
    const asUser=async(id)=>db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id}',false);`);
    await asUser(owner);
    const a=(await db.query("select public.create_owned_business('A','Owner') as id")).rows[0].id;
    await asUser(other);
    const b=(await db.query("select public.create_owned_business('B','Other') as id")).rows[0].id;
    await db.exec(`reset role; insert into public.business_members(business_id,user_id,display_name,email,role) values('${a}','${staff}','Staff','staff@test.invalid','employee');
      insert into public.module_permissions(business_id,member_id,module,allowed) select '${a}',id,'clients',true from public.business_members where user_id='${staff}';`);
    await asUser(owner);
    await db.query(`insert into public.business_state(business_id,state_key,module,value) values('${a}','gest-clients','clients','[]'),('${a}','state:Financeiro:transactions','finance','[]')`);
    await assert.rejects(db.query(`insert into public.business_state(business_id,state_key,module,value) values('${a}','state:Financeiro:settings','clients','{}')`));
    await asUser(other);
    assert.equal((await db.query(`select * from public.business_state where business_id='${a}'`)).rows.length,0);
    await assert.rejects(db.query(`insert into public.business_state(business_id,state_key,module,value) values('${a}','gest-stock-records','inventory','[]')`));
    await asUser(staff);
    assert.deepEqual((await db.query('select state_key from public.business_state')).rows.map(row=>row.state_key),['gest-clients']);
    assert.equal((await db.query(`update public.business_state set value='[{"id":"real"}]' where business_id='${a}' and state_key='gest-clients' and version=1 returning version`)).rows[0].version,2);
    assert.equal((await db.query(`update public.business_state set value='[]' where business_id='${a}' and state_key='gest-clients' and version=1 returning version`)).rows.length,0);
    await assert.rejects(db.query(`update public.business_state set business_id='${b}' where state_key='gest-clients'`));
    await asUser(owner);
    assert.equal((await db.query("select count(*)::int as n from public.audit_events where action like 'state_saved:%'")).rows[0].n,3);
  } finally { await db.close(); }
});

test('quota rejection restores last committed state and keeps other saves usable', async () => {
  const errors=[];
  const store=new RemoteStorage({load:async()=>[],write:async(key,module,value,version)=>{
    if(value.includes('excess')) throw new Error('Limite de pacientes do plano atingido.');
    return {state_key:key,value,version:version+1};
  }},error=>errors.push(error));
  const key='gest-clients';
  await store.hydrate();
  store.setItem(key,'[1]');
  store.setItem(key,'[1,"excess"]');
  store.setItem(key,'[1,"excess",3]');
  await assert.rejects(store.flush(),/Limite de/);
  assert.equal(store.getItem(key),'[1]');
  assert.equal(errors.length,1);
  store.setItem(key,'[]');
  await store.flush();
  assert.equal(store.version(key),2);
});

test('agenda recebe apenas versões novas e encerra a escuta com a clínica',async()=>{
 const key='gest-agenda-events'
 const row=(version)=>({state_key:key,value:JSON.stringify([version]),version})
 let closed=0
 const store=new RemoteStorage({load:async()=>[row(1)],write:async()=>assert.fail()},assert.fail)
 await store.hydrate()
 store.listen(()=>()=>{closed++})
 assert.equal(await store.receive(row(3)),true)
 assert.equal(await store.receive(row(2)),false)
 assert.equal(await store.receive(row(3)),false)
 assert.equal(store.getItem(key),'[3]')
 store.close()
 assert.equal(closed,1)
 assert.equal(await store.receive(row(4)),false)
})
test('agenda não substitui uma edição local pendente por eco de gravação',async()=>{
 let release
 const key='gest-agenda-events', gate=new Promise(r=>release=r)
 const store=new RemoteStorage({load:async()=>[],write:async(k,m,v,version)=>{
   assert.equal(version,0)
   await gate
   return {state_key:k,value:v,version:1}
 }},assert.fail)
 await store.hydrate()
 store.setItem(key,'[1]')
 const incoming=store.receive({state_key:key,value:'[2]',version:2})
 assert.equal(store.getItem(key),'[1]')
 release()
 assert.equal(await incoming,true)
 assert.equal(store.getItem(key),'[2]')
 assert.equal(store.version(key),2)
})

test('revisões de Mensagens e CRM isolam clínica e módulo e não publicam conteúdo', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema private;
      create table businesses(id uuid primary key);
      create table business_state(business_id uuid, module text, state_key text, version int, value text);
      create function private.module_allowed(b uuid, m text) returns boolean language sql as $$
        select b='00000000-0000-0000-0000-000000000001' and m='support'
      $$;
    `);
    const sql = await readFile('supabase/migrations/20261228043000_communication_revisions.sql','utf8');
    await db.exec(sql.split('alter publication')[0]);
    await db.exec(`
      insert into businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
      insert into business_state
        select id,m,k,1,'privado' from businesses cross join (values
          ('support','state:Atendimento:messages'),('support','state:Atendimento:contacts'),
          ('crm','state:CRM:leads'),('crm','state:CRM:stages'),('support','state:Atendimento:records')
        ) t(m,k);
      update business_state set version=2 where state_key='state:Atendimento:messages';
    `);
    assert.equal((await db.query('select * from communication_revisions')).rows.length,8);
    await db.exec('set role authenticated');
    const {rows} = await db.query('select * from communication_revisions order by state_key');
    assert.deepEqual(rows.map(r=>[r.state_key,r.version]),[['state:Atendimento:contacts',1],['state:Atendimento:messages',2]]);
    assert.ok(rows.every(r=>r.business_id.endsWith('1') && !('value' in r)));
  } finally { await db.close(); }
});
test('upload com falha descarta a linha provisória e permite nova tentativa sem recarregar', async () => {
  const key='gest-document-records', errors=[];
  let first=true;
  const store=new RemoteStorage({
    load:async()=>[{state_key:key,value:'[["original"]]',version:2}],
    write:async(k,module,value,version)=>{
      assert.equal(version,2);
      if(first){first=false;throw new Error('Não foi possível salvar o arquivo');}
      return {state_key:k,value,version:3};
    }
  },e=>errors.push(e));
  await store.hydrate();
  store.setItem(key,'[["novo"]]');
  await assert.rejects(store.flush(),/arquivo/);
  assert.equal(store.getItem(key),'[["original"]]');
  assert.equal(errors.length,1);
  store.setItem(key,'[["novo"]]');
  await store.flush();
  assert.equal(store.version(key),3);
});

test('conflito com outra pessoa mostra a versão do banco e não bloqueia as próximas gravações', async () => {
  const errors = [], server = new Map([['gest-agenda-events', { value: '[]', version: 1 }]]);
  const store = new RemoteStorage({
    load: async () => [...server].map(([state_key, row]) => ({ state_key, ...row })),
    write: async (state_key, module, value, version) => {
      const current = server.get(state_key) ?? { version: 0 };
      if (current.version !== version) throw new Error('Registro alterado por outra pessoa. A tela foi atualizada.');
      server.set(state_key, { value, version: version + 1 });
      return { state_key, value, version: version + 1 };
    },
  }, error => errors.push(error));
  await store.hydrate();
  server.set('gest-agenda-events', { value: '["colega"]', version: 2 });
  store.setItem('gest-agenda-events', '["minha"]');
  await assert.rejects(store.flush(), /outra pessoa/);
  await new Promise(resolve => setTimeout(resolve));
  assert.equal(store.getItem('gest-agenda-events'), '["colega"]');
  store.setItem('gest-agenda-events', '["colega","minha"]');
  store.setItem('gest-clients', '[1]');
  await store.flush();
  assert.equal(server.get('gest-agenda-events').value, '["colega","minha"]');
  assert.equal(server.get('gest-clients').value, '[1]');
  assert.equal(errors.length, 1);
});

test('depois de uma falha sem recuperação, cada nova gravação perdida é avisada', async () => {
  const errors = [];
  const store = new RemoteStorage({ load: async () => [], write: async () => { throw new Error('Sem conexão'); } }, error => errors.push(error.message));
  await store.hydrate();
  store.setItem('gest-clients', '[1]');
  await assert.rejects(store.flush());
  store.setItem('gest-stock-records', '[]');
  store.setItem('gest-stock-records', '[["a"]]');
  await assert.rejects(store.flush());
  assert.ok(errors.length > 1);
  assert.match(errors.at(-1), /não estão sendo salvas/);
});
