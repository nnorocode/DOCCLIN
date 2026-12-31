import test from 'node:test';
import assert from 'node:assert/strict';
import {fullDatabaseFixture} from './full-database-fixture.mjs';
import {K,run} from '../supabase/functions/doc-reception/engine.ts';

test('DOC IA → Tarefas → sininho por usuário → Mensagens e histórico do CRM',async()=>{
  const f=await fullDatabaseFixture();
  try {
    const zone='America/Manaus';
    await f.db.exec('reset role');
    await f.db.query('insert into public.doc_reception_config(business_id,config) values($1,$2)',[f.business,{zone}]);
    const {today,yesterday}=await f.one("select (now() at time zone $1)::date::text today,((now() at time zone $1)::date-1)::text yesterday",[zone]);
    const output=run({cfg:{zone,permissions:{}},recipient:'5500000000000',now:yesterday+'T09:00',
      stamp:yesterday+'T13:00:00Z',values:{},state:{},text:'me chame amanhã'});
    const [task]=output.changes[K.tasks];
    assert.equal(task.due,today);
    await f.asUser(f.users.owner);
    for(const key of [K.contacts,K.tasks]) await f.write(key,output.changes[key]);
    const alerts=async(seen=[]) => (await f.one('select public.callback_notifications($1,$2) v',[f.business,seen])).v;
    for(const [role,user] of Object.entries(f.users)){
      await f.asUser(user);
      if(role==='dentist'){assert.deepEqual(await alerts(),[]);continue}
      const [notice]=await alerts();
      assert.equal(notice.id,task.id+':'+today);
      assert.equal(notice.unread,true);
      await alerts([notice.id]);
      assert.equal((await alerts())[0].unread,false);
    }
    await f.asUser(f.users.reception);
    const future = {...task,due:'2999-01-01'};
    await f.write(K.tasks,[future]);
    assert.deepEqual(await alerts(),[]);
    const moved = {...task,due:yesterday};
    await f.write(K.tasks,[moved]);
    assert.deepEqual((await alerts()).map(n=>[n.id,n.unread]),[[task.id+':'+yesterday,true]]);
    await f.write(K.tasks,[{...moved,stage:'Concluída'}]);
    for(const id of Object.values(f.users)){
      await f.asUser(id);
      assert.deepEqual(await alerts(),[]);
    }
    await f.asUser(f.users.reception);
    assert.equal((await f.visible(K.contacts)).find(c=>c.callbackTask===task.id).stage,'Resolvidos');
    const history=await f.visible('gest-contact-journeys');
    assert.equal(history['callback:'+task.id].completedBy,f.users.reception);
    await f.asUser(f.other.owner);
    assert.deepEqual(await alerts(),[]);
  }finally{await f.db.close()}
});

test('DOC IA em simulação → Agenda, Pacientes, CRM e Mensagens com nova leitura a cada fala',async()=>{
  const f=await fullDatabaseFixture();
  const b=f.business, p='5500000000000';
  const cfg={active:true,hours:2,zone:'America/Manaus',schedule:'1,2,3,4,5 08:00-12:00',duration:30,permissions:{}};
  try{
    await f.db.exec('reset role');
    await f.db.query("insert into public.clinic_whatsapp_connections(business_id,account_id,phone_id,display_phone,token_encrypted,dry_run) values($1,'00001','00002','fictício','inativo',true)",[b]);
    await f.db.query('insert into public.doc_reception_config(business_id,config,manager) values($1,$2,$3)',[b,cfg,f.users.owner]);
    await f.db.query('insert into public.doc_reception_threads(business_id,phone) values($1,$2)',[b,p]);
    const say=async text=>{
      await f.asUser(f.users.owner);
      await f.db.exec('reset role');
      const thread=await f.one('select revision,state from public.doc_reception_threads where business_id=$1 and phone=$2',[b,p]);
      await f.db.exec('set role service_role');
      const {rows}=await f.db.query('select * from public.doc_reception_snapshot($1,$2)',[b,p]);
      assert.ok(rows.length);
      const versions=Object.fromEntries(Object.values(K).map(k=>[k,0])),values={};
      for(const row of rows){versions[row.state_key]=Number(row.version);values[row.state_key]=JSON.parse(row.value)}
      const out=run({cfg,recipient:p,stamp:'2026-12-21T12:00:00Z',now:'2026-12-21T09:00',values,state:thread.state,text});
      assert.equal(Boolean(out.human),false,text);
      const commit=async()=> (await f.one('select public.doc_reception_commit($1,$2,$3,null,$4,$5,$6,$7,$8,$9,true) ok',
        [b,p,thread.revision,cfg,versions,out.changes,out.state,!!out.human,!!out.closed])).ok;
      assert.equal(await commit(),true,text);
      assert.equal(await commit(),false,'repetição');
    };
    const check=async(date,status)=>{
      await f.asUser(f.users.reception);
      const events=await f.visible(K.events);
      assert.equal(events.length,1);
      assert.equal(events[0].date,date);
      assert.equal(events[0].status,status);
      assert.equal(events[0].patientId,(await f.visible(K.patients))[0].id);
      assert.equal((await f.visible(K.leads)).length,1);
      assert.ok((await f.visible(K.contacts)).length);
      return events[0].id;
    };
    const identity='Ana Fictícia, 01/01/1990';
    for(const line of ['marcar',identity,'sim','22/12/2026','09:00','sim']) await say(line);
    const id=await check('2026-12-22','confirmed');
    for(const line of ['remarcar',identity,'23/12/2026 10:00','sim']) await say(line);
    assert.equal(await check('2026-12-23','confirmed'),id);
    for(const line of ['cancelar',identity,'sim']) await say(line);
    assert.equal(await check('2026-12-23','canceled'),id);
    await f.db.exec('reset role');
    assert.equal((await f.one('select count(*)::int n from public.clinic_whatsapp_messages')).n,0);
    for(const uid of Object.values(f.users)){
      await f.asUser(uid);
      await assert.rejects(f.one('select * from public.doc_reception_snapshot($1,$2)',[b,p]),/permission denied/);
    }
    await f.db.exec('reset role');
    // Com a vigência encerrada, o worker deve parar antes de montar o contexto.
    await f.db.query("update public.businesses set trial_ends_at=now()-interval '1 day' where id=$1",[b]);
    await f.db.exec('set role service_role');
    const expired=await f.db.query('select state_key from public.doc_reception_snapshot($1,$2)',[b,p]);
    assert.equal(expired.rows.length,0);
  }finally{await f.db.close()}
});
