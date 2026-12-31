import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fullDatabaseFixture} from './full-database-fixture.mjs';

test('Equipe e Ponto: jornada salva, marcação individual, repetição e revogação', async () => {
  const f = await fullDatabaseFixture();
  try {
    const state = async () => (await f.one('select public.clock_state($1) v',[f.business])).v;
    const workers = (await state()).workers;
    assert.equal(workers.length,4);
    await f.write('gest-time-clock',{workers: workers.map(w=>({...w,start:'09:15',end:'18:15'})),
      place:{name:'Local fictício',latitude:-3,longitude:-60,radius:150}});
    for (const [role,uid] of Object.entries(f.users)) {
      await f.asUser(uid);
      const manager = ['owner','admin'].includes(role);
      const current = await state();
      assert.equal(current.workers.length,manager ? 4 : 1);
      assert.equal(current.workers[0].start,'09:15');
      const device=randomUUID(), request=randomUUID();
      const mark=id=>f.one('select public.mark_clock($1,$2,$3,-3,-60,5) v',[f.business,id,device]);
      await assert.rejects(mark(request),/Vincule/);
      await f.one('select public.bind_clock_device($1,$2)',[f.business,device]);
      const first=await mark(request);
      assert.equal(first.v.type,'entrada');
      assert.deepEqual(await mark(request),first);
      await assert.rejects(mark(randomUUID()),/Aguarde/);
      await f.db.exec('reset role');
      await f.db.query("update public.clock_events set at=now()-interval '1 hour' where id=$1",[request]);
      await f.asUser(uid);
      assert.equal((await mark(randomUUID())).v.type,'saída');
      if (!manager) assert.equal((await state()).records.length,2);
    }
    await f.asUser(f.users.owner);
    assert.equal((await state()).records.length,8);
    const {id}=await f.one('select id from public.business_members where user_id=$1',[f.users.reception]);
    await f.one("select public.set_member_permissions($1,'reception',false,$2)",[id,{}]);
    await f.asUser(f.users.reception);
    await assert.rejects(state(),/Permission denied/);
  } finally { await f.db.close(); }
});

test('Configurações → resumo semanal na segunda às 8h locais, só para gestores inscritos', async () => {
  const f=await fullDatabaseFixture();
  try {
    const session=async id=>{
      await f.db.exec('reset role');
      const sid=randomUUID(), other=randomUUID();
      await f.db.query('insert into auth.sessions(id,user_id) values($1,$3),($2,$3)',[sid,other,id]);
      await f.asUser(id);
      const select=key=>f.one("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:key})]);
      await select(sid);
      await f.one('select public.my_sessions($1)',[other]);
      await select(other);
      await assert.rejects(f.one('select public.own_options($1)',[f.business]),/Sessão encerrada/);
      await select(sid);
    };
    const options=()=>f.one("select public.own_options($1,null,true,'America/Manaus') v",[f.business]);
    for(const [role,id] of Object.entries(f.users)){
      await session(id);
      if(['owner','admin'].includes(role)) await options();
      else await assert.rejects(options(),/Acesso negado/);
      const {v}=await f.one('select public.own_options($1) v',[f.business]);
      assert.equal(v.weekly,['owner','admin'].includes(role));
    }
    await f.db.exec('reset role');
    const recipients=async at=>(await f.db.query('select u from private.weekly_eligible($1)',[at])).rows.map(r=>r.u).sort();
    assert.deepEqual(await recipients('2027-01-04T11:59Z'),[]);
    assert.deepEqual(await recipients('2027-01-04T12:00Z'),[f.users.owner,f.users.admin].sort());
    assert.deepEqual(await recipients('2027-01-05T12:00Z'),[]);
    await session(f.users.admin);
    await f.one('select public.own_options($1,null,false)',[f.business]);
    await f.db.exec('reset role');
    assert.deepEqual(await recipients('2027-01-04T12:00Z'),[f.users.owner]);
  } finally {await f.db.close()}
});
