import test from 'node:test';import assert from 'node:assert/strict';
import {databaseFixture} from './database-fixture.mjs';
const patient='patient-fixture',encounter='50000000-0000-0000-0000-000000000001';
async function setup(f,quantity='5',expiry='2099-12-31'){
 const {db,business}=f;
 await f.writeState('gest-clients',[{id:patient,name:'Fixture'}]);
 await f.writeState('gest-stock-records',[['stock-1','Material','Produto',quantity,'Agora','R$ 5,00','Ativo','lot-1',expiry]]);
 await f.writeState('gest-agenda-events',[{id:1,patientId:patient,status:'confirmed'}]);
 const document={patientId:patient,patientName:'Fixture',encounters:[],documents:[],steps:[]};
 const saved=await db.query('select public.save_clinical_record($1,$2,$3,0) as result',[business,patient,document]);
 return {document,version:saved.rows[0].result.version,entry:{id:encounter,appointmentId:'1',service:'Fixture service',amount:100.01,installments:3,paymentMethod:'Pix',returnDate:'2099-12-31',coverage:{kind:'Particular'},order:{lines:[],materials:[{id:'stock-1',quantity:2}],fee:0},products:[]}};
}
test('finalization commits encounter, stock, agenda and balanced installments exactly once',async()=>{
 const f=await databaseFixture();try{const s=await setup(f);
 const first=(await f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5) as result',[f.business,patient,s.document,s.entry,s.version])).rows[0].result;
 const tasks=(await f.db.query("select value::jsonb as data from public.business_state where state_key='state:Tarefas:cards'")).rows[0].data;assert.equal(tasks.length,1);assert.equal(tasks[0].due,'2099-12-31');
 assert.equal(first.data.encounters.length,1);assert.equal(first.data.draft,undefined);
 const again=(await f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5) as result',[f.business,patient,s.document,s.entry,s.version])).rows[0].result;assert.equal(again.already_finalized,true);
 const stock=(await f.db.query("select value::jsonb as data from public.business_state where state_key='gest-stock-records'")).rows[0].data;assert.equal(stock[0][3],'3');
 const agenda=(await f.db.query("select value::jsonb as data from public.business_state where state_key='gest-agenda-events'")).rows[0].data;assert.equal(agenda[0].status,'completed');
 const finance=(await f.db.query('select data from public.financial_transactions')).rows[0].data;assert.equal(finance.installments.reduce((n,p)=>n+p.amountCents,0),10001);assert.equal(finance.directCostCents,1000);
 assert.equal((await f.db.query('select count(*)::int as n from public.inventory_movements')).rows[0].n,1);
 }finally{await f.db.close();}
});
test('insufficient stock or expired lot rolls back the complete finalization',async()=>{
 const f=await databaseFixture();try{const s=await setup(f,'1');
 await assert.rejects(f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5)',[f.business,patient,s.document,s.entry,s.version]),/Saldo insuficiente/);
 assert.equal((await f.db.query('select count(*)::int as n from public.financial_transactions')).rows[0].n,0);
 assert.equal((await f.db.query('select count(*)::int as n from public.encounters')).rows[0].n,0);
 assert.equal((await f.db.query("select value::jsonb->0->>'status' as status from public.business_state where state_key='gest-agenda-events'")).rows[0].status,'confirmed');
 await f.writeState('gest-stock-records',[['stock-1','Material','Produto','5','Agora','R$ 5,00','Ativo','lot-1','2000-01-01']]);
 await assert.rejects(f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5)',[f.business,patient,s.document,s.entry,s.version]),/Lote vencido/);
 }finally{await f.db.close();}
});
test('clinical snapshots reject concurrent edits and changes to finalized history',async()=>{
 const f=await databaseFixture();try{const s=await setup(f);
 await assert.rejects(f.db.query('select public.save_clinical_record($1,$2,$3,0)',[f.business,patient,s.document]),/alterado/);
 await assert.rejects(f.db.query('select public.save_clinical_record($1,$2,$3,$4)',[f.business,patient,{...s.document,encounters:[s.entry]},s.version]),/workflow/);
 await f.asUser(f.other);await assert.rejects(f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5)',[f.business,patient,s.document,s.entry,s.version]),/Permission denied/);
 }finally{await f.db.close();}
});
test('financial settlement is atomic and available without clinical read permission',async()=>{
 const f=await databaseFixture();try{const s=await setup(f);
 await f.db.query('select public.finalize_encounter($1,$2,$3,$4,$5)',[f.business,patient,s.document,s.entry,s.version]);
 await f.db.exec(`reset role;insert into public.business_members(business_id,user_id,display_name,email,role)values('${f.business}','${f.other}','Finance','finance@example.invalid','employee');insert into public.module_permissions(business_id,member_id,module,allowed)select business_id,id,'finance',true from public.business_members where business_id='${f.business}' and user_id='${f.other}';`);
 await f.asUser(f.other);
 assert.equal((await f.db.query('select * from public.clinical_records')).rows.length,0);
 const id='CLIN-'+encounter, part=id+'-1';
 const paid=(await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5) as result',[f.business,id,part,'settle',1])).rows[0].result;
 assert.equal(paid.data.installments[0].status,'paid');
 await assert.rejects(f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5)',[f.business,id,part,'cancel',1]),/alterado/);
 await f.db.query('select public.settle_financial_installment($1,$2,$3,$4,$5)',[f.business,id,part,'cancel',paid.version]);
 await f.asUser(f.owner);const clinical=(await f.db.query('select data from public.clinical_records')).rows[0].data;assert.equal(clinical.encounters[0].paidDates['1'],undefined);
 assert.equal((await f.db.query('select count(*)::int as n from public.payment_events')).rows[0].n,2);
 }finally{await f.db.close();}
});
