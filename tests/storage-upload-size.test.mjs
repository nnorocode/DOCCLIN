import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {databaseFixture} from "./database-fixture.mjs";
test("Storage aceita a pré-validação, exige tamanho final e mantém a franquia",async()=>{
 const f=await databaseFixture();
 const migration=path=>readFile(new URL("../supabase/migrations/"+path,import.meta.url),"utf8");
 try {
  await f.db.exec("reset role;alter table storage.objects add column metadata jsonb;update public.businesses set plan='pro';");
  await f.db.exec((await migration("20261219015833_enforce_clinic_limits.sql")).split("create table if not exists private.invitation_attempts")[0]);
  await f.db.exec(await migration("20261230185500_storage_upload_size.sql"));
  const insert="insert into storage.objects(bucket_id,name,metadata) values('app-files','"+f.business+"/documents/qa','{}')";
  await f.db.exec("begin;"+insert+";rollback;");
  await assert.rejects(f.db.exec(insert),/Tamanho do arquivo/);
  await f.db.exec("begin;"+insert+";update storage.objects set metadata='{\"size\":87584}';commit;");
  await assert.rejects(f.db.exec("update storage.objects set metadata='{\"size\":5000000001}'"),/Limite de arquivos/);
  assert.equal((await f.db.query("select metadata->>'size' as size from storage.objects")).rows[0].size,"87584");
 }finally{await f.db.close()}
});
