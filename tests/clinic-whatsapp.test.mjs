import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const backend=await import('../supabase/functions/_shared/clinic-whatsapp.ts');
const rule={enabled:true,days:1,text:'Olá, {nome}! Sua consulta é em {data}. Responda para confirmar.'};
const now=new Date('2026-12-15T16:00:00Z');
const appointment={id:42,eventType:'consulta',status:'pending',date:'2026-12-16',startMinutes:870,patientId:'p'};
const patient={id:'p',name:'Paciente Exemplo',phone:'(11) 90000-0000',whatsappReminderOptIn:true};

test('clinic catalog builds stable account-safe names and uses fictitious approval examples',async()=>{
  const body='Olá, {nome}! Sua consulta é em {data}.';
  const model=await backend.catalogTemplate('Confirmação de consulta',body,'UTILITY','clinic-a');
  assert.match(model.name,/^docclin_confirmacao_de_consulta_[0-9a-f]{24}$/);
  assert.deepEqual(await backend.catalogTemplate('Confirmação de consulta',body,'UTILITY','clinic-a'),model);
  assert.notEqual((await backend.catalogTemplate('Confirmação de consulta',body,'UTILITY','clinic-b')).name,model.name);
  assert.equal(model.body,'Olá, {{1}}! Sua consulta é em {{2}}.');
  assert.deepEqual(model.examples,['Paciente Exemplo','30/12/2026']);
  assert.equal(await backend.catalogTemplate('Consulta','Olá, {documento}!','UTILITY','clinic-a'),null);
  assert.equal(await backend.catalogTemplate('Consulta','Olá, {nome}','UTILITY','clinic-a'),null);
  assert.equal(await backend.catalogTemplate('Consulta',body,'AUTHENTICATION','clinic-a'),null);
});

test('models and reminders use clinic calendar, patient ID, permission and unique slot',async()=>{
  const template=await backend.reminderTemplate(rule.text);
  assert.deepEqual(template.variables,['nome','data']);
  assert.match(template.name,/^clinica_lembrete_consulta_[0-9a-f]{16}$/);
  assert.equal(await backend.reminderTemplate('Olá! {mensagem}'),null);
  const select=(events,patients,settings=rule,date=now)=>backend.eligibleReminders('America/Sao_Paulo',date,settings,events,patients);
  assert.deepEqual(select([appointment],[patient]),[{recipient:'5511900000000',values:{nome:'Paciente Exemplo',data:'16/12/2026 às 14:30',hora:'14:30'},requestKey:'reminder:42:2026-12-16:870'}]);
  assert.equal(select([{...appointment,status:'canceled'},{...appointment,patientId:'outro'},{...appointment,eventType:'reuniao'}, {...appointment,date:'2026-12-17'}],[patient]).length,0);
  assert.equal(select([appointment],[{...patient,whatsappReminderOptIn:false}]).length,0);
  assert.equal(select([appointment],[patient],{...rule,enabled:false}).length,0);
  assert.equal(select([appointment],[patient],rule,new Date('2026-12-15T07:00:00Z')).length,0);
});

test('simulation records a distinct idempotency key without contacting the Meta provider',async()=>{
  globalThis.Deno={env:{get:name=>name==='CLINIC_WHATSAPP_LIVE_SEND'?'true':undefined}};
  const writes=new Map();
  const db={from:()=>({insert:row=>({select:()=>({single:async()=>{
    if(writes.has(row.request_key))return {error:{code:'23505'}};
    writes.set(row.request_key,row);return {data:{id:1}};
  }})})})};
  const link={business_id:'test',account_id:'10001',phone_id:'10002',display_phone:'test',token_encrypted:'intentionally-invalid',dry_run:true,reminder_template:null};
  assert.equal(await backend.sendClinicMessage(db,link,'5511900000000','reply:1','Teste',{}),'simulated');
  assert.equal(await backend.sendClinicMessage(db,link,'5511900000000','reply:1','Teste',{}),'duplicate');
  assert.equal(writes.get('simulation:reply:1').status,'simulated');
});

test('routing uses both provider identifiers, deduplicates events, and blocks browser roles',async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.businesses(id uuid primary key); create table public.business_state(business_id uuid,state_key text,value text);");
    for(const file of ['20261028041057_whatsapp_webhook_inbox.sql','20261215202600_clinic_whatsapp.sql','20261217140000_clinic_whatsapp_template_catalog.sql']){
      await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
    }
    const clinic='10000000-0000-0000-0000-000000000001';
    await db.query('insert into public.businesses values($1)',[clinic]);
    await db.query("insert into public.clinic_whatsapp_connections(business_id,account_id,phone_id,display_phone,token_encrypted) values($1,'10001','10002','exemplo','fixture')",[clinic]);
    const event=(account,phone)=>({object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{from:'5511900000000',id:'wamid.fixture',type:'text',text:{body:'Texto fictício'}}]}}]}]});
    await db.exec('set role service_role');
    for(const [digit,account,phone] of [['a','10000','10002'],['b','10001','10000'],['c','10001','10002'],['d','10001','10002']]){
      await db.query('select public.route_clinic_whatsapp_webhook($1,$2)',[digit.repeat(64),event(account,phone)]);
    }
    const history=await db.query('select * from public.clinic_whatsapp_threads($1,$2)',[clinic,'10002']);
    assert.equal(history.rows.length,1);
    assert.equal(history.rows[0].body,'Texto fictício');
    assert.equal((await db.query('select count(*)::int as count from public.clinic_whatsapp_messages')).rows[0].count,1);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(db.query('select * from public.clinic_whatsapp_connections'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_messages'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_templates'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_reminder_inputs($1)',[clinic]),/permission denied/);
  }finally{await db.close();}
});
