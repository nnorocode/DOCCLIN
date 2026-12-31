import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fullDatabaseFixture} from './full-database-fixture.mjs';

test('Solicitação → convite → cadastro confirmado → Negócio e piloto sem cobrança', async () => {
  const f=await fullDatabaseFixture();
  const {db,one,users,asUser}=f;
  const email='piloto@example.invalid', uid=randomUUID();
  const request=()=>one("select public.request_pilot('Pessoa',$1,'92999990000','Ipê','Manaus','AM') id",[email]);
  const service=()=>db.exec('reset role; set role service_role');
  const invite=id=>one('select public.invite_pilot($1) token',[id]);
  const accept=token=>one('select public.accept_pilot($1) id',[token]);
  try {
    await service();
    const {id}=await request();
    assert.equal((await request()).id,id);
    const {token}=await invite(id);
    for(const user of Object.values(users)){
      await asUser(user);
      await assert.rejects(invite(id),/permission denied/);
      await assert.rejects(accept(token),/Convite/);
      await assert.rejects(one('select * from private.pilot_requests'),/permission denied/);
    }
    await db.exec('reset role');
    const meta={business_name:'Ipê Azul',full_name:'Pessoa',city:'Manaus',state:'AM',requested_plan:'plus',
      onboarding_priorities:['Agenda'],onboarding_profile:{equipe:'3'},onboarding_schedule:{days:['Segunda']}};
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[uid,email,meta]);
    await asUser(uid);
    await assert.rejects(accept(token),/Convite/);
    await db.exec('reset role');
    await db.query('update auth.users set email_confirmed_at=now() where id=$1',[uid]);
    await asUser(uid);
    await assert.rejects(accept(randomUUID()),/Convite/);
    await db.exec('reset role');
    await db.query("update private.pilot_requests set expires_at=now()-interval '1 day' where id=$1",[id]);
    await asUser(uid);
    await assert.rejects(accept(token),/Convite/);
    await service();
    const next=(await invite(id)).token;
    await asUser(uid);
    await assert.rejects(accept(token),/Convite/);
    const business=(await accept(next)).id;
    assert.equal((await accept(next)).id,business);
    assert.equal((await f.one("select count(*)::int n from public.business_members where user_id=$1 and role='owner'",[uid])).n,1);
    const settings=await one("select value::jsonb v from public.business_state where business_id=$1 and state_key='gest-business-settings'",[business]);
    assert.equal(settings.v.name,meta.business_name);
    await db.exec('reset role');
    const row=await one("select b.plan,b.status,b.trial_ends_at=p.activated_at+interval '2 months' exact,p.onboarding from private.pilot_requests p join public.businesses b on b.id=p.business_id where p.id=$1",[id]);
    assert.deepEqual(row,{plan:'pro',status:'approved',exact:true,onboarding:{priorities:['Agenda'],profile:{equipe:'3'},schedule:{days:['Segunda']}}});
    await db.query("update public.businesses set trial_ends_at=now()+interval '5 minutes' where id=$1",[business]);
    await db.exec('select private.extend_free_pilots()');
    assert.equal((await one('select trial_ends_at is null as continued from public.businesses where id=$1',[business])).continued,true);
    await service();
    await assert.rejects(invite(id),/Convite/);
  } finally {await db.close()}
});

test('Metadados sozinhos não liberam Pro, convite não altera clínica já aprovada', async () => {
  const f=await fullDatabaseFixture();
  const {db,one,asUser}=f;
  try {
    const uid=randomUUID(), email='outra-pessoa@example.invalid';
    await db.exec('reset role');
    await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),$3)',
      [uid,email,{status:'approved',requested_plan:'pro',trial_ends_at:null}]);
    await db.exec('set role service_role');
    const {token}=await one("select public.invite_pilot(public.request_pilot('Pessoa',$1,'92999990000','Ipê','Manaus','AM')) token",[email]);
    await asUser(uid);
    await assert.rejects(one('select public.accept_pilot($1)',[token]),/Conclua/);
    const {id}=await one("select public.create_owned_business('Anterior','Pessoa') id");
    await assert.rejects(one('select public.accept_pilot($1)',[token]),/Conclua/);
    await db.exec('reset role');
    assert.equal((await one('select status from public.businesses where id=$1',[id])).status,'pending');
    assert.equal((await one('select activated_at from private.pilot_requests where email=$1',[email])).activated_at,null);
    await db.query('update auth.users set raw_user_meta_data=$2 where id=$1',[uid,{business_name:'Anterior',full_name:'Pessoa',onboarding_priorities:[],onboarding_profile:{}}]);
    await db.query("update public.businesses set status='approved',plan='plus' where id=$1",[id]);
    await asUser(uid);
    await assert.rejects(one('select public.accept_pilot($1)',[token]),/Convite/);
    await db.exec('reset role');
    assert.equal((await one('select plan from public.businesses where id=$1',[id])).plan,'plus');
    // Entrar antes de aceitar cria a clínica pendente. O convite ativa essa mesma clínica.
    await db.query("update public.businesses set status='pending',plan='pro' where id=$1",[id]);
    await asUser(uid);
    assert.equal((await one('select public.accept_pilot($1) id',[token])).id,id);
    await db.exec('reset role');
    const active=await one("select status,plan,details->>'city' city,details->>'state' state,trial_ends_at>now()+interval '58 days' as trial from public.businesses where id=$1",[id]);
    assert.deepEqual(active,{status:'approved',plan:'pro',city:'Manaus',state:'AM',trial:true});
  } finally {await db.close()}
});
