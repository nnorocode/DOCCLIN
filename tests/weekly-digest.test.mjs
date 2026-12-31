import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from '../supabase/functions/weekly-digest/report.ts';

const row=(kind,amountCents,status='paid',dueDate='2026-12-16')=>({
  kind,grossCents:amountCents,discountBps:0,taxBps:0,feeBps:0,directCostCents:0,
  description:'Nome confidencial',
  installments:[{amountCents,status,settledAt:status==='paid'?dueDate:null,dueDate}]
});
const render=ledger=>report({clinic:'A & <x>',patients:2,appointments:4,done:1,start:'2026-12-14',end:'2026-12-20',until:'2026-12-27',ledger},'2026-12-21');

test('Resumo usa caixa da semana anterior e apenas pendências da próxima semana',()=>{
 const html=render([row('income',10000),row('expense',2000),row('expense',1500,'pending','2026-12-27'),row('expense',1700,'pending','2026-12-28')]);
 for (const value of ['100,00','20,00','80,00','15,00','14/12/2026','27/12/2026']) assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/Nome confidencial|17,00/);
});
test('Resumo escapa nome da clínica e aceita semana sem movimento',()=>{
 const html=render([]);
 assert.match(html,/A &amp; &lt;x&gt;/);
 assert.equal(html.match(/>R\$\s0,00/g)?.length,5);
 assert.doesNotMatch(html,/NaN|undefined|Contas em atraso/);
});
test('Resumo compara com a semana anterior, mostra os dias e só destaca atraso quando existe',()=>{
 const html=report({clinic:'Clínica',patients:2,appointments:5,done:3,days:[2,0,3,0,0,0,0],previous:{patients:2,done:4,start:'2026-12-07',end:'2026-12-13'},
  start:'2026-12-14',end:'2026-12-20',until:'2026-12-27',ledger:[row('income',10000),row('income',4000,'paid','2026-12-09'),row('income',900,'overdue','2026-11-30'),row('expense',700,'pending','2026-12-01')]},'2026-12-21');
 const text=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
 assert.match(text,/R\$ 60,00 a mais que na semana anterior/);
 assert.match(text,/Consultas realizadas 3 1 a menos que na semana anterior/);
 assert.match(text,/Novos pacientes 2 Igual à semana anterior/);
 assert.match(text,/2 seg ter 3 qua qui sex sáb dom/);
 assert.match(text,/Contas em atraso R\$ 7,00 A receber em atraso R\$ 9,00/);
});
