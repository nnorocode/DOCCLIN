import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseFixture } from './database-fixture.mjs';
import { readFile } from 'node:fs/promises';

test('proposal conversion commits one sale and one receivable, and retries reuse them', async () => {
 const f=await databaseFixture();
 try {
  const migration=await readFile(new URL('../supabase/migrations/20261211031653_convert_proposal_to_sale.sql',import.meta.url),'utf8');
  await f.db.exec('reset role');
  await f.db.exec(migration);
  await f.asUser(f.owner);
  const key='state:Propostas:records';
  await f.writeState(key,[['p1','Proposta fictícia','Serviço','2026-12-10','150,01','Ativo']]);
  const convert=async(value='150,01')=>(await f.db.query("select public.convert_proposal_to_sale($1,'p1','Cliente fictício','Cartão',3,$2) as result",[f.business,value])).rows[0].result;
  await assert.rejects(convert(),/Ative Vendas integradas/);
  await f.writeState('state:Configurações:integrations',{sales:true});
  await assert.rejects(convert('1'),/valor da proposta mudou/);
  await f.asUser(f.other);
  await assert.rejects(convert(),/Permission denied/);
  await f.asUser(f.owner);
  assert.deepEqual(await convert(),{sale_id:'proposal-p1',already_converted:false});
  assert.deepEqual(await convert(),{sale_id:'proposal-p1',already_converted:true});
  const { rows }=await f.db.query("select data,amount_cents from public.financial_transactions where source='sale'");
  assert.equal(rows.length,1);
  assert.equal(Number(rows[0].amount_cents),15001);
  assert.equal(rows[0].data.customer,'Cliente fictício');
  assert.deepEqual(rows[0].data.installments.map(x=>x.amountCents),[5000,5000,5001]);
  const state=(await f.db.query("select state_key,value from public.business_state where state_key in ('state:Vendas:records','state:Propostas:records')")).rows;
  assert.equal(JSON.parse(state.find(x=>x.state_key===key).value)[0][5],'Convertida');
  assert.equal(JSON.parse(state.find(x=>x.state_key==='state:Vendas:records').value).length,1);
 } finally { await f.db.close(); }
});
