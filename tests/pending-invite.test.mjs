import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {databaseFixture} from "./database-fixture.mjs";

test("o convite só vincula o destinatário confirmado com senha e aceite único",async()=>{
  const {db,business,owner,asUser}=await databaseFixture();
  const uid="40000000-0000-0000-0000-000000000019";
  try {
    await db.exec("reset role; alter table auth.users add column invited_at timestamptz, add column email_confirmed_at timestamptz, add column encrypted_password text;");
    await db.exec(await readFile(new URL("../supabase/migrations/20261220213520_pending_clinic_invites.sql",import.meta.url),"utf8"));
    await db.exec(`insert into auth.users(id,email,invited_at) values('${uid}','invite@example.invalid',now());
      select public.register_invited_member('${business}','${uid}','Teste','invite@example.invalid','reception','${owner}');`);
    const id=(await db.query("select id from private.clinic_invitations")).rows[0].id;
    const accept=async()=> (await db.query("select public.clinic_invitation($1) as result",[id])).rows[0].result;
    await asUser(owner);
    assert.equal(await accept(),null);
    await asUser(uid);
    assert.equal(await accept(),null);
    await db.exec(`reset role; update auth.users set email_confirmed_at=now() where id='${uid}'`);
    await asUser(uid);
    assert.equal((await db.query("select public.clinic_invitation() as info")).rows[0].info.role,"reception");
    await assert.rejects(accept(),/senha/);
    await db.exec("reset role");
    assert.equal((await db.query("select id from public.business_members where user_id=$1",[uid])).rows.length,0);
    await db.exec(`update auth.users set encrypted_password='fixture' where id='${uid}'`);
    await asUser(uid);
    assert.equal((await accept()).accepted,true);
    assert.equal(await accept(),null);
    assert.equal((await db.query("select role from public.business_members where user_id=$1 and active",[uid])).rows[0].role,"reception");
  } finally {await db.close();}
});
