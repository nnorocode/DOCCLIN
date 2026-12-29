import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const backend=await import('../supabase/functions/_shared/clinic-whatsapp.ts');
const rule={enabled:true,days:1,text:'Olá, {nome}! Sua consulta é em {data}. Responda para confirmar.'};
const now=new Date('2026-12-15T16:00:00Z');
const appointment={id:42,eventType:'consulta',status:'pending',date:'2026-12-16',startMinutes:870,patientId:'p'};
const patient={id:'p',name:'Paciente Exemplo',phone:'(11) 90000-0000',whatsappReminderOptIn:true};

test('automation candidates follow their business event, consent and clinic time',()=>{
  const inputs={
    patients:[{...patient,birthday:'2000-12-15'}],
    agenda:[
      {id:'1',rule:'reservation',at:'2026-12-15T14:00:00Z',patientId:'p',date:'2026-12-16',startMinutes:870},
      {id:'2',rule:'appointmentConfirmed',at:'2026-12-15T15:00:00Z',patientId:'p',date:'2026-12-16',startMinutes:870},
    ],
    visits:[{id:'3',patientId:'p',at:'2026-12-14T16:00:00Z',date:'2026-12-14',returnDate:'2026-12-16'}],
    billing:[{id:'4',part:'1',patientId:'p',date:'2026-12-16'},{id:'5',part:'1',patientId:'other',date:'2026-12-16'}],
  };
  const wants={reservation:[0,'1'],appointmentConfirmed:[0,'2'],aftercare:[1,'3'],return:[1,'p:2026-12-16'],birthday:[0,'p:2026'],billingDue:[1,'4:1']};
  for(const [kind,[days,key]] of Object.entries(wants)){
    const select=(date,rows)=>backend.automationCandidates('America/Sao_Paulo',date,kind,days,rows);
    assert.deepEqual(select(now,inputs).map(row=>row.requestKey),['automation:'+kind+':'+key]);
    assert.deepEqual(select(now,{...inputs,patients:[]}),[]);
    assert.deepEqual(select(new Date('2026-12-15T07:00:00Z'),inputs),[]);
  }
});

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
    await db.exec("create schema private; create table public.encounters(business_id uuid,id uuid,patient_id text,registered_at timestamptz,data jsonb); create table public.financial_transactions(business_id uuid,id text,encounter_id uuid,data jsonb);");
    for(const file of ['20261028041057_whatsapp_webhook_inbox.sql','20261215202600_clinic_whatsapp.sql','20261217140000_clinic_whatsapp_template_catalog.sql','20261218140000_clinic_whatsapp_automation_events.sql','20261218141000_clinic_whatsapp_custom_automations.sql','20261218143000_clinic_whatsapp_virtual_welcome.sql']){
      await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
    }
    const clinic='10000000-0000-0000-0000-000000000001';
    await db.query('insert into public.businesses values($1)',[clinic]);
    await db.query("insert into public.clinic_whatsapp_connections(business_id,account_id,phone_id,display_phone,token_encrypted) values($1,'10001','10002','exemplo','fixture')",[clinic]);
    await db.query("insert into public.clinic_whatsapp_templates(business_id,account_id,name,title,body,requested_category,status) values($1,'10001','docclin_example','Modelo de teste','Olá!','UTILITY','SIMULATED')",[clinic]);
    const addRule=(account)=>db.query("insert into public.clinic_whatsapp_custom_automations(business_id,account_id,template_name,title,trigger_kind,days) values($1,$2,'docclin_example','Regra de teste','appointmentConfirmed',0) returning enabled",[clinic,account]);
    assert.equal((await addRule('10001')).rows[0].enabled,false);
    await assert.rejects(addRule('10001'),/duplicate key/);
    await assert.rejects(addRule('10009'),/foreign key/);
    const pending={id:7,eventType:'consulta',patientId:'p',date:'2099-12-31',status:'pending'};
    await db.query("insert into public.business_state values($1,'gest-agenda-events',$2)",[clinic,JSON.stringify([pending])]);
    for(const status of ['confirmed','pending','confirmed']){
      await db.query("update public.business_state set value=$2 where business_id=$1",[clinic,JSON.stringify([{...pending,status}])]);
    }
    assert.deepEqual((await db.query("select rule from public.clinic_whatsapp_agenda_events order by rule")).rows.map(r=>r.rule),['appointmentConfirmed','reservation']);
    const inputs=await db.query("select public.clinic_whatsapp_automation_inputs($1,current_date,current_date+2) as inputs",[clinic]);
    assert.deepEqual(inputs.rows[0].inputs.agenda.map(r=>r.rule),['appointmentConfirmed']);
    const event=(account,phone)=>({object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{from:'5511900000000',id:'wamid.fixture',type:'text',text:{body:'Texto fictício'}}]}}]}]});
    await db.exec('set role service_role');
    for(const [digit,account,phone] of [['a','10000','10002'],['b','10001','10000'],['c','10001','10002'],['d','10001','10002']]){
      await db.query('select public.route_clinic_whatsapp_webhook($1,$2)',[digit.repeat(64),event(account,phone)]);
    }
    const history=await db.query('select * from public.clinic_whatsapp_threads($1,$2)',[clinic,'10002']);
    assert.equal(history.rows.length,1);
    assert.equal(history.rows[0].body,'Texto fictício');
    const welcome=()=>db.query("select * from public.clinic_whatsapp_virtual_welcome($1,'10002','wamid.fixture')",[clinic]);
    assert.equal((await welcome()).rows.length,0);
    await db.exec('reset role');
    await db.query("insert into public.business_state values($1,'state:Atendimento:virtual-replies','{\"greeting\":true}')",[clinic]);
    await db.exec('set role service_role');
    assert.deepEqual((await welcome()).rows,[{recipient:'5511900000000',greeting:'Olá! Como podemos ajudar?'}]);
    assert.equal((await db.query('select count(*)::int as count from public.clinic_whatsapp_messages')).rows[0].count,1);
    const media=event('10001','10002');
    media.entry[0].changes[0].value.messages=[
      {from:'5511900000001',id:'wamid.audio',type:'audio',audio:{id:'audio-fixture'}},
      {from:'5511900000000',id:'wamid.followup',type:'text',text:{body:'Tenho outra pergunta'},timestamp:String(Math.floor(Date.now()/1000)+1)},
    ];
    await db.query('select public.route_clinic_whatsapp_webhook($1,$2)',['e'.repeat(64),media]);
    const byMessage=(id)=>db.query("select * from public.clinic_whatsapp_virtual_welcome($1,'10002',$2)",[clinic,id]);
    assert.deepEqual((await byMessage('wamid.audio')).rows,[{recipient:'5511900000001',greeting:'Olá! Como podemos ajudar?'}]);
    assert.deepEqual((await byMessage('wamid.followup')).rows,[]);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(db.query('select * from public.clinic_whatsapp_connections'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_messages'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_templates'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_custom_automations'),/permission denied/);
    await assert.rejects(db.query('select * from public.clinic_whatsapp_reminder_inputs($1)',[clinic]),/permission denied/);
    await assert.rejects(db.query('select public.clinic_whatsapp_automation_inputs($1,current_date,current_date)',[clinic]),/permission denied/);
  }finally{await db.close();}
});

test('marketing image templates are separate and only read the clinic campaign files',async()=>{
  const args=['Natal','Boas festas, {nome}!','MARKETING','clinic-a'];
  assert.notEqual((await backend.catalogTemplate(...args)).name,(await backend.catalogTemplate(...args,true)).name);
  const {campaignImage}=await import('../supabase/functions/clinic-whatsapp/media.ts');
  const file='a'.repeat(64)+'.png';
  const ref='docclin-storage://app-files/clinic-a/support/'+file;
  const png=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'});
  const db={storage:{from:()=>({download:async path=>{assert.equal(path,'clinic-a/support/'+file);return {data:png}}})}};
  assert.equal(await campaignImage(db,'clinic-a',ref),png);
  await assert.rejects(campaignImage(db,'clinic-b',ref),/image/);
  await assert.rejects(campaignImage(db,'clinic-a',ref.replace('support','patients')),/image/);
});

test('seasonal schedules respect year rollover, movable holidays, local hours and campaign consent',async()=>{
  const {holiday,seasonalCandidates}=await import('../supabase/functions/clinic-whatsapp/seasonal.ts');
  assert.equal(holiday('carnival',2027),'2027-02-09');
  assert.equal(holiday('easter',2027),'2027-03-28');
  assert.equal(holiday('mothers-day',2027),'2027-05-09');
  assert.equal(holiday('black-friday',2027),'2027-11-26');
  const rule={id:'new-year',automaticSend:true,offset:'3 dias antes',audience:'Todos os clientes ativos'};
  const person={name:'Ana',phone:'(92) 99999-0000',status:'Ativo',birthday:'1999-01-06',whatsappCampaignOptIn:true};
  const run=(changes={},people=[person],at='2026-12-29T12:00Z')=>seasonalCandidates({...rule,...changes},people,new Date(at),'America/Manaus');
  assert.equal(run()[0].requestKey,'seasonal:new-year:2027-01-01:5592999990000');
  assert.deepEqual(run({automaticSend:false}),[]);
  assert.deepEqual(run({},[person],'2026-12-29T11:59Z'),[]);
  assert.deepEqual(run({},[person],'2026-12-30T00:00Z'),[]);
  assert.deepEqual(run({offset:'No dia'}),[]);
  assert.deepEqual(run({},[{...person,whatsappCampaignOptIn:false},{...person,status:'Inativo'}]),[]);
  assert.equal(run({},[person,person]).length,1);
  assert.equal(run({audience:'Clientes com aniversário próximo'}).length,1);
  assert.equal(run({audience:'Lista personalizada',customAudience:'ANA'}).length,1);
  const pair=[{...person,id:'one'},{...person,id:'two',phone:'5592999990001'}];
  const custom={audience:'Lista personalizada',customAudience:'Ana',patientIds:['two']};
  assert.deepEqual(run(custom,pair).map(x=>x.recipient),['5592999990001']);
  assert.equal(run({...custom,patientIds:['one','two']},pair).length,2);
  assert.deepEqual(run({...custom,patientIds:[]}),[]);
  assert.deepEqual(run(custom,[{...pair[1],whatsappCampaignOptIn:false}]),[]);
  assert.deepEqual(run({audience:'Lista personalizada',customAudience:'Ana'},[person,person]),[]);
  assert.deepEqual(run({audience:'Lista personalizada',customAudience:'Outra'}),[]);
});
