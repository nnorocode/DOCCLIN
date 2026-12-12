import test from 'node:test';import assert from 'node:assert/strict';
import {databaseFixture} from './database-fixture.mjs';
const patient='commission-patient',id='50000000-0000-0000-0000-000000000011';
async function setup(f,mode='installments'){
 await f.writeState('gest-clients',[{id:patient,name:'Fixture'}]);
 await f.writeState('state:Catálogo:commercial-terms',{svc:{commissionRate:10}});
 const document={patientId:patient,patientName:'Fixture',encounters:[],documents:[],steps:[]};
 const saved=(await f.db.query('select public.save_clinical_record($1,$2,$3,0) as result',[f.business,patient,document])).rows[0].result;
 const entry={id,service:'Fixture',amount:999999,installments:3,paymentMethod:'Cartão',coverage:{kind:'Particular'},order:{lines:[{id:'a',serviceId:'svc',name:'A',price:100.01,quantity:1,cost:10},{id:'b',name:'B',price:200,quantity:1,cost:20},{id:'c',name:'C',price:100,quantity:1,cost:10}],materials:[],discount:10,fee:99},products:[],payment:{receiptMode:mode,firstReceiptDate:'2026-01-31',feePercent:2.5,processor:'Fixture processor',choices:{a:{mode:'catalog',rate:99,beneficiary:'Fixture A',dueDate:'2026-02-10'},b:{mode:'custom',rate:12.5,beneficiary:'Fixture B',dueDate:'2026-03-10'},c:{mode:'none',rate:100}},commissions:[{amountCents:999999}]}};
 const finish=()=>f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5) as result',[f.business,patient,document,entry,saved.version]);
 return {entry,finish};
}
test('server recalculates discounted proportional commissions, independent clinic receipts and idempotent finalization',async()=>{
 const f=await databaseFixture();try{const s=await setup(f);const result=(await s.finish()).rows[0].result;
 const entry=result.data.encounters[0];assert.equal(entry.amount,360.01);assert.deepEqual(entry.payment.commissions.map(c=>[c.id,c.rate,c.baseCents,c.amountCents]),[['a',10,9000,900],['b',12.5,18000,2250]]);
 assert.equal(entry.payment.commissions[0].beneficiary,'Fixture A');assert.equal(entry.payment.commissions[0].dueDate,'2026-02-10');
 const rows=(await f.db.query('select id,data from public.financial_transactions')).rows;assert.equal(rows.length,3);
 const income=rows.find(r=>r.id===`CLIN-${id}`).data;assert.equal(income.feeBps,250);assert.equal(income.processor,'Fixture processor');assert.equal(income.customerInstallments,3);
 assert.deepEqual(income.installments.map(p=>p.dueDate),['2026-01-31','2026-02-28','2026-03-31']);assert.equal(income.installments.reduce((n,p)=>n+p.amountCents,0),36001);
 assert.equal((await s.finish()).rows[0].result.already_finalized,true);assert.equal((await f.db.query('select count(*)::int as n from public.financial_transactions')).rows[0].n,3);
 const commission=rows.find(r=>r.id.startsWith('CLINCOM-')).data;
 let version=1;for(const action of ['settle','cancel','settle','reopen']){const payment=(await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5) as result',[f.business,commission.id,commission.installments[0].id,action,version])).rows[0].result;version=payment.version;assert.equal(payment.data.installments[0].status,action==='settle'?'paid':'pending');}
 const clinical=(await f.db.query('select data from public.clinical_records')).rows[0].data;assert.deepEqual(clinical.encounters[0].paidDates,{});assert.equal(clinical.encounters[0].payment.commissions[0].paidAt,undefined);
 }finally{await f.db.close();}
});
test('single receipt and commission validation rollback preserve the whole transaction',async()=>{
 const f=await databaseFixture();try{const s=await setup(f,'single');delete s.entry.payment.choices.a.beneficiary;
 await assert.rejects(s.finish(),/beneficiário/);assert.equal((await f.db.query('select count(*)::int as n from public.encounters')).rows[0].n,0);
 s.entry.payment.choices.a.beneficiary='Fixture A';await s.finish();assert.equal((await f.db.query("select data from public.financial_transactions where id=$1",[`CLIN-${id}`])).rows[0].data.installments.length,1);
 }finally{await f.db.close();}
});
test('manual commission uses server base, duplicate request is safe and generic edits cannot forge a commission',async()=>{
 const f=await databaseFixture();try{await setup(f);const tx={id:'income-fixture',source:'manual',kind:'income',description:'Fixture',competenceDate:'2026-10-21',grossCents:10001,discountBps:1000,taxBps:100,feeBps:200,directCostCents:500,paymentMethod:'Pix',installments:[{id:'income-fixture-1',transactionId:'income-fixture',number:1,total:1,amountCents:9001,dueDate:'2026-10-21',status:'pending'}]};
 await f.db.query('select public.save_finance_batch($1,$2,$3)',[f.business,[tx],{[tx.id]:0}]);
 const params=[f.business,'50000000-0000-0000-0000-000000000012',tx.id,'Fixture',10];const register=()=>f.db.query('select public.register_manual_commission($1,$2,$3,$4,$5) as result',params);
 const first=(await register()).rows[0].result;assert.equal(first.data.grossCents,900);assert.equal(first.data.commissionBaseCents,9001);await register();
 assert.equal((await f.db.query('select count(*)::int as n from public.financial_transactions')).rows[0].n,2);
 await assert.rejects(f.db.query('select public.save_finance_batch($1,$2,$3)',[f.business,[first.data],{[first.data.id]:1}]),/comissões/);
 await f.asUser(f.other);await assert.rejects(register(),/Permission denied/);
 }finally{await f.db.close();}
});

test('changed catalog commission and price reject confirmation without creating ledger rows', async()=>{
 const f=await databaseFixture();try {
  await f.db.exec('reset role');
  await f.db.exec(await (await import('node:fs/promises')).readFile(new URL('../supabase/migrations/20261212231643_atomic_catalog_pricing_and_commission_review.sql',import.meta.url),'utf8'));
  await f.asUser(f.owner);
  const s=await setup(f);
  s.entry.payment.reviewedCatalogRates={a:9};
  await assert.rejects(s.finish(),/comissão do catálogo mudou/);
  s.entry.payment.reviewedCatalogRates.a=10;
  s.entry.order.lines[0].catalogPrice=100;
  await f.writeState('gest-priced-catalog',[['svc','Kit','Serviço','2026-12-12','R$ 110,00','Ativo']]);
  await assert.rejects(s.finish(),/preço do catálogo mudou/);
  assert.equal((await f.db.query('select count(*)::int as n from public.financial_transactions')).rows[0].n,0);
  s.entry.order.lines[0].catalogPrice=110;
  assert.equal((await s.finish()).rows[0].result.data.encounters[0].payment.commissions[0].rate,10);
 }finally{await f.db.close();}
});

test('catalog pricing rolls back every state write on stale version',async()=>{
 const f=await databaseFixture();try{
  await f.db.exec('reset role');
  await f.db.exec(await (await import('node:fs/promises')).readFile(new URL('../supabase/migrations/20261212231643_atomic_catalog_pricing_and_commission_review.sql',import.meta.url),'utf8'));
  await f.asUser(f.owner);
  await f.writeState('state:Precificação:draft',{name:'Antes'});
  const entries={
   'gest-priced-catalog':{version:0,value:[['svc','Serviço']]},
   'state:Catálogo:commercial-terms':{version:0,value:{svc:{commissionRate:12}}},
   'state:Catálogo:inputs:svc':{version:0,value:{Tipo:'Serviço'}},
   'state:Precificação:draft':{version:0,value:{name:'Depois'}},
  };
  const save=()=>f.db.query('select public.save_catalog_pricing($1,$2)',[f.business,entries]);
  await assert.rejects(save(),/alterado por outra pessoa/);
  assert.equal((await f.db.query("select count(*)::int as n from public.business_state where state_key = 'gest-priced-catalog' or state_key like 'state:Catálogo:%'")).rows[0].n,0);
  entries['state:Precificação:draft'].version=1;
  await save();
  assert.equal((await f.db.query("select count(*)::int as n from public.business_state where state_key = 'gest-priced-catalog' or state_key like 'state:Catálogo:%'")).rows[0].n,3);
 }finally{await f.db.close();}
});
