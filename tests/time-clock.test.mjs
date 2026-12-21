import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseFixture} from './database-fixture.mjs';
test('clock uses own membership, server timestamp, geofence and idempotency',async()=>{
 const f=await databaseFixture();try {
 await f.writeState('gest-time-clock',{workers:[],records:[],place:{name:'Fixture',latitude:-3,longitude:-60,radius:150}});
 const device='60000000-0000-0000-0000-000000000001',request='60000000-0000-0000-0000-000000000002';
 await f.db.query('select public.bind_clock_device($1,$2)',[f.business,device]);
 await assert.rejects(f.db.query('select public.mark_clock($1,$2,$3,$4,$5,$6)',[f.business,request,device,0,0,5]),/Fora do raio/);
 await assert.rejects(f.db.query('select public.mark_clock($1,$2,$3,$4,$5,$6)',[f.business,request,device,-3,-60,200]),/imprecisa|Não foi possível confirmar a localização/);
 const first=(await f.db.query('select public.mark_clock($1,$2,$3,$4,$5,$6) as result',[f.business,request,device,-3,-60,5])).rows[0].result;
 assert.equal(first.type,'entrada');assert.equal(first.distance,0);assert.ok(Math.abs(Date.now()-Date.parse(first.at))<60000);
 await f.db.query('select public.mark_clock($1,$2,$3,$4,$5,$6)',[f.business,request,device,-3,-60,5]);
 const state=(await f.db.query('select public.clock_state($1) as result',[f.business])).rows[0].result;assert.equal(state.records.length,1);
 await assert.rejects(f.db.query("delete from public.clock_events"),/permission denied/);
 await f.asUser(f.other);await assert.rejects(f.db.query('select public.clock_state($1)',[f.business]),/Permission denied/);
 }finally{await f.db.close();}
});
