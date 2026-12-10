import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {databaseFixture} from './database-fixture.mjs';
async function enable(f){await f.db.exec(`reset role;insert into public.assistant_config(business_id,enabled,daily_limit,monthly_limit) values('${f.business}',true,1,2);`);await f.asUser(f.owner);}
const reserve=(f,id=randomUUID(),question='Como estão as receitas?')=>f.db.query('select public.reserve_assistant_question($1,$2,$3) as r',[f.business,id,question]).then(r=>r.rows[0].r);
const status=f=>f.db.query('select public.assistant_status($1) as r',[f.business]).then(r=>r.rows[0].r);
async function finish(f,id,result,error=null){await f.db.exec('reset role;set role service_role;');await f.db.query('select public.finish_assistant_request($1,$2,1,$3,$4,$5)',[f.business,id,result,{input_tokens:100,output_tokens:40},error]);await f.asUser(f.owner);}

test('failed paid output retains cache and total output usage while releasing question allowance',async()=>{
 const f=await databaseFixture();try{
  await enable(f);const id=randomUUID();await reserve(f,id);
  await f.db.exec('reset role;set role service_role;');
  await f.db.query('select public.finish_assistant_request($1,$2,1,$3,$4,$5)',[f.business,id,{}, {input_tokens:1000,input_tokens_details:{cached_tokens:200},output_tokens:1800,output_tokens_details:{reasoning_tokens:1200}},'incomplete_output']);
  const rows=(await f.db.query('select input_tokens,cached_tokens,output_tokens,status from public.assistant_attempts where business_id=$1 and request_id=$2',[f.business,id])).rows;
  assert.deepEqual(rows,[{input_tokens:1000,cached_tokens:200,output_tokens:1800,status:'failed'}]);
  // At 01:00 UTC on Nov 1, the company in São Paulo is still in October.
  await f.db.exec(`reset role;update public.assistant_attempts set recorded_at='2026-10-31 23:00:00+00';`);
  const exportSql=readFileSync(new URL('../supabase/assistant-usage-export.sql',import.meta.url),'utf8').replace('<UUID_DA_EMPRESA_DE_TESTE>',f.business).replaceAll('now()',"'2026-11-01 01:00:00+00'::timestamptz");
  assert.equal((await f.db.query(exportSql)).rows[0].report_input.attempts.length,1);
  await f.db.query("update public.assistant_config set timezone='UTC' where business_id=$1",[f.business]);
  assert.equal((await f.db.query(exportSql)).rows[0].report_input.attempts.length,0);
  await f.asUser(f.owner);assert.equal((await status(f)).dailyRemaining,1);
 }finally{await f.db.close();}
});
test('quota reservations are atomic, idempotent, shared and technical errors release allowance',async()=>{
 const f=await databaseFixture();try{await enable(f);const id=randomUUID();const [a,b]=await Promise.all([reserve(f,id),reserve(f)]);assert.equal(a.reserved,true);assert.equal(b.status,'limit');assert.equal((await reserve(f,id)).status,'running');
 await finish(f,id,{},'provider_unavailable');assert.equal((await status(f)).dailyRemaining,1);
 const next=randomUUID();await reserve(f,next);await finish(f,next,{answer:'Receitas do período informado.'});assert.equal((await status(f)).dailyRemaining,0);assert.equal((await reserve(f,next)).answer,'Receitas do período informado.');
 await f.db.exec(`reset role;update public.assistant_requests set local_day=local_day-1 where id='${next}';`);await f.asUser(f.owner);assert.equal((await status(f)).dailyRemaining,1);assert.equal((await status(f)).monthlyRemaining,1);
 await f.db.exec(`reset role;update public.assistant_requests set local_month=(local_month-interval '1 month')::date where id='${next}';`);await f.asUser(f.owner);assert.equal((await status(f)).monthlyRemaining,2);
 assert.equal((await f.db.query('select * from public.assistant_requests')).rows.length,2);
 await f.asUser(f.other);await assert.rejects(status(f),/gestores/);assert.equal((await f.db.query('select * from public.assistant_requests')).rows.length,0);
 }finally{await f.db.close();}
});
test('employee denied even with assistant permission; managers have private histories; context excludes personal data',async()=>{
 const f=await databaseFixture();try{await enable(f);await f.writeState('gest-clients',[{id:'personal-secret',name:'Paciente Exemplo',email:'secret@example.invalid'}]);await assert.rejects(reserve(f,randomUUID(),'Paciente Exemplo deve algo?'),/identificar/);await assert.rejects(reserve(f,randomUUID(),'Email secret@example.invalid'),/pessoais/);
 const id=randomUUID();await reserve(f,id);await finish(f,id,{answer:'Resposta controlada.'});
 await f.db.exec(`reset role;insert into public.business_members(business_id,user_id,display_name,email,role) values('${f.business}','${f.other}','Fixture','fixture@example.invalid','employee');insert into public.module_permissions(business_id,member_id,module,allowed)select business_id,id,'assistant',true from public.business_members where business_id='${f.business}' and user_id='${f.other}';`);
 await f.asUser(f.other);await assert.rejects(status(f),/gestores/);await assert.rejects(f.db.query('select public.assistant_context($1)',[f.business]),/permission denied/);
 await f.db.exec(`reset role;update public.business_members set role='admin' where business_id='${f.business}' and user_id='${f.other}';`);await f.asUser(f.other);assert.equal((await status(f)).dailyRemaining,0);assert.equal((await f.db.query('select * from public.assistant_requests where business_id=$1',[f.business])).rows.length,0);
 await f.db.exec('reset role;set role service_role;');const context=(await f.db.query('select public.assistant_context($1) as r',[f.business])).rows[0].r;assert.equal(JSON.stringify(context).includes('secret'),false);assert.equal(JSON.stringify(context).includes('Paciente'),false);
 }finally{await f.db.close();}
});
test('queue allows a single worker, validates cards, retains daily success and records separate usage',async()=>{
 const f=await databaseFixture();try{await enable(f);await f.db.exec('reset role;set role service_role;');const jobs=(await f.db.query('select * from public.claim_assistant_jobs()')).rows;assert.equal(jobs.length,1);assert.equal((await f.db.query('select * from public.claim_assistant_jobs()')).rows.length,0);
 await assert.rejects(f.db.query('select public.finish_assistant_request($1,$2,1,$3,$4,null)',[f.business,jobs[0].id,{cards:[{}]},{}]),/Card inválido/);
 await f.db.query('select public.finish_assistant_request($1,$2,1,$3,$4,null)',[f.business,jobs[0].id,{cards:[]},{input_tokens:200,output_tokens:10}]);assert.equal((await f.db.query('select * from public.claim_assistant_jobs()')).rows.length,0);
 await f.asUser(f.owner);const current=await status(f);assert.deepEqual(current.insight.cards,[]);assert.equal(current.dailyRemaining,1);
 await f.db.exec('reset role;');assert.equal((await f.db.query('select kind,input_tokens from public.assistant_attempts')).rows[0].kind,'insight');
 }finally{await f.db.close();}
});

test('financial indicators match cents-rounded discounts, net expenses and income-only direct costs',async()=>{
 const f=await databaseFixture();try{const date=(await f.db.query("select to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD') as date")).rows[0].date;
 const tx=(id,kind,gross,discount,amount,direct,fee,tax)=>({id,kind,source:'manual',description:'Fixture',category:'Fixture',competenceDate:date,grossCents:gross,discountBps:discount,directCostCents:direct,feeBps:fee,taxBps:tax,paymentMethod:'Pix',installments:[{id:id+'-1',transactionId:id,number:1,total:1,amountCents:amount,dueDate:date,status:'pending'}]});
 await f.db.query('select public.save_finance_batch($1,$2,$3)',[f.business,[tx('income','income',10001,1000,9001,100,275,100),tx('expense','expense',2000,2500,1500,50,0,0)],{income:0,expense:0}]);
 await f.db.exec('reset role;set role service_role;');const numbers=(await f.db.query('select public.assistant_context($1) as r',[f.business])).rows[0].r.finance;
 assert.equal(numbers.revenueAfterDiscountCents,9001);assert.equal(numbers.expenseCents,1500);assert.equal(numbers.directCostsCents,100);assert.equal(numbers.feesCents,248);assert.equal(numbers.taxCents,90);assert.equal(numbers.operatingResultCents,7063);
 }finally{await f.db.close();}
});

test('queued daily work is not claimed after manager deactivation or trial expiry',async()=>{
 const f=await databaseFixture();try{await enable(f);await f.db.exec('reset role;set role service_role;');await f.db.query('select * from public.claim_assistant_jobs()');
 await f.db.exec(`reset role;update public.assistant_requests set status='queued',lease_until=null;update public.business_members set active=false where business_id='${f.business}';set role service_role;`);
 assert.equal((await f.db.query('select * from public.claim_assistant_jobs()')).rows.length,0);
 await f.db.exec(`reset role;update public.business_members set active=true where business_id='${f.business}';update public.businesses set trial_ends_at=now()-interval '1 day' where id='${f.business}';set role service_role;`);
 assert.equal((await f.db.query('select * from public.claim_assistant_jobs()')).rows.length,0);
 await f.db.exec(`reset role;update public.businesses set trial_ends_at=now()+interval '1 day' where id='${f.business}';set role service_role;`);
 assert.equal((await f.db.query('select * from public.claim_assistant_jobs()')).rows.length,1);
 }finally{await f.db.close();}
});
