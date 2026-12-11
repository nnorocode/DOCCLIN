import { readFile } from 'node:fs/promises';
import test from 'node:test';import assert from 'node:assert/strict';import {databaseFixture} from './database-fixture.mjs';
test('enabled sales integration posts once and protects settled sale values',async()=>{
 const f=await databaseFixture();try{
 await f.writeState('state:Configurações:integrations',{sales:true,calendar:false});
 const sale=['fixture-sale','Cliente fictício','Venda','Agora','R$ 120,01','Ativo','__fields:'+JSON.stringify({Data:'2026-10-13'})];
 await f.writeState('state:Vendas:records',[sale]);
 const first=(await f.db.query('select data,version from public.financial_transactions')).rows[0];assert.equal(first.data.grossCents,12001);assert.equal(first.data.source,'sale');
 await f.writeState('state:Vendas:records',[sale]);assert.equal((await f.db.query('select count(*)::int as n from public.financial_transactions')).rows[0].n,1);
 await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5)',[f.business,first.data.id,first.data.installments[0].id,'settle',first.version]);
 await assert.rejects(f.writeState('state:Vendas:records',[[...sale.slice(0,4),'R$ 130,00',...sale.slice(5)]]),/Estorne/);
 await assert.rejects(f.writeState('state:Vendas:records',[]),/Estorne/);
 }finally{await f.db.close();}
});
test('sales finance respects discount, installments and unchanged settlements',async()=>{
 const f=await databaseFixture();try {
  await f.writeState('state:Configurações:integrations',{sales:true});
  const key='state:Vendas:records';
  const sale=['new-sale','Venda fictícia','Cartão','2026-01-31','120,01','Ativo','10','3','Cliente fictício','2','20'];
  await f.writeState(key,[sale]);
  const read=async()=>(await f.db.query("select data,version,amount_cents from public.financial_transactions where id='SALE-new-sale'")).rows[0];
  const first=await read();
  assert.equal(Number(first.amount_cents),10801);
  assert.equal(first.data.grossCents,12001);
  assert.equal(first.data.discountBps,1000);
  assert.equal(first.data.feeBps,200);
  assert.equal(first.data.directCostCents,2000);
  assert.equal(first.data.paymentMethod,'Cartão');
  assert.equal(first.data.customer,'Cliente fictício');
  assert.deepEqual(first.data.installments.map(x=>[x.amountCents,x.dueDate]),[[3600,'2026-01-31'],[3600,'2026-02-28'],[3601,'2026-03-31']]);
  await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5)',[f.business,first.data.id,first.data.installments[0].id,'settle',first.version]);
  sale[1]='Venda editada';
  await f.writeState(key,[sale]);
  assert.equal((await read()).data.installments[0].status,'paid');
  sale[7]='2';
  await assert.rejects(f.writeState(key,[sale]),/Estorne/);
  assert.equal((await read()).data.installments.length,3);
 } finally { await f.db.close(); }
});

test('reversing a settlement invalidates only its reconciliation, including same-day re-settlement', async () => {
 const f = await databaseFixture();
 try {
  await f.db.exec('reset role');
  await f.db.exec(await readFile(new URL('../supabase/migrations/20261211185650_invalidate_reconciliation_on_reversal.sql', import.meta.url), 'utf8'));
  await f.asUser(f.owner);
  await f.writeState('state:Configurações:integrations', {sales:true});
  await f.writeState('state:Vendas:records', [['reconcile-sale','Venda fictícia','Pix','2026-12-11','100','Ativo','0','2']]);
  const key = 'state:Financeiro:bank-reconciled';
  const transactionId = 'SALE-reconcile-sale';
  const [first, second] = [1,2].map(number => transactionId + '-' + number);
  const settle = async (part, action) => {
   const { rows: [row] } = await f.db.query('select version from public.financial_transactions where id=$1', [transactionId]);
   return f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5)', [f.business, transactionId, part, action, row.version]);
  };
  const marked = async () => (await f.db.query('select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2', [f.business,key])).rows[0].value;
  await settle(first,'settle');
  await settle(second,'settle');
  await f.writeState(key, [first, second]);
  await settle(first,'cancel');
  assert.deepEqual(await marked(),[second]);
  await settle(first,'settle');
  assert.deepEqual(await marked(),[second]);
  await f.writeState(key,[first,second]);
  await settle(first,'reopen');
  assert.deepEqual(await marked(),[second]);
 } finally { await f.db.close(); }
});
