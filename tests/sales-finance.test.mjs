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
