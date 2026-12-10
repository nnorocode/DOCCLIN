import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseFixture} from './database-fixture.mjs';

test('state writes require a revision and reject direct writes and stale snapshots',async()=>{
 const f=await databaseFixture();try{
  await f.writeState('state:Tarefas:cards',[]);
  await assert.rejects(f.db.query('select public.write_business_state($1,$2,$3,null)',[f.business,'state:Tarefas:cards','[]']),/versão válida/);
  await assert.rejects(f.db.query('select public.write_business_state($1,$2,$3,0)',[f.business,'state:Tarefas:cards','[]']),/alterado/);
  await assert.rejects(f.db.query('update public.business_state set value=$1 where business_id=$2',['[]',f.business]),/permission denied/);
  await f.asUser(f.other);
  await assert.rejects(f.db.query('select public.write_business_state($1,$2,$3,1)',[f.business,'state:Tarefas:cards','[]']),/Permission denied/);
 }finally{await f.db.close();}
});

test('finance rejects missing fields, fabricated settlements and edits to paid amounts',async()=>{
 const f=await databaseFixture();try{
  const entry={id:'manual-fixture',source:'manual',kind:'income',description:'Fixture',competenceDate:'2026-10-14',grossCents:1000,discountBps:0,taxBps:0,feeBps:0,directCostCents:0,paymentMethod:'Pix',installments:[{id:'part-1',transactionId:'manual-fixture',number:1,total:1,amountCents:1000,dueDate:'2026-10-14',status:'pending'}]};
  const save=(value,version=0)=>f.db.query('select public.save_finance_batch($1,$2,$3)',[f.business,[value],{[entry.id]:version}]);
  await assert.rejects(save({...entry,kind:undefined}),/inválido/);
  await assert.rejects(save({...entry,installments:undefined}),/inválidas/);
  await assert.rejects(save({...entry,installments:[{...entry.installments[0],status:'paid'}]}),/liquidação/);
  await assert.rejects(save({...entry,installments:[{...entry.installments[0],settledAt:'2026-10-14'}]}),/liquidação/);
  await assert.rejects(save({...entry,cancelled:true}),/cancelamento/);
  await save(entry);
  await assert.rejects(f.db.query('select public.settle_financial_installment($1,$2,$3,$4,null)',[f.business,entry.id,'part-1','settle']),/versão válida/);
  const result=(await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,1) as result',[f.business,entry.id,'part-1','settle'])).rows[0].result;
  await assert.rejects(save({...result.data,grossCents:2000,installments:[{...result.data.installments[0],amountCents:2000}]},result.version),/Estorne/);
  const again=(await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5) as result',[f.business,entry.id,'part-1','settle',result.version])).rows[0].result;
  assert.equal(again.version,result.version);
  assert.equal((await f.db.query('select count(*)::int as n from public.payment_events')).rows[0].n,1);
 }finally{await f.db.close();}
});
