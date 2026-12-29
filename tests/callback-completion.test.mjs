import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {databaseFixture} from './database-fixture.mjs';

test('callback completion resolves only its linked conversation and keeps one CRM event', async()=>{
  const f=await databaseFixture();
  try {
    await f.db.exec('reset role');
    for (const file of ['20261228043000_communication_revisions.sql','20261229011815_complete_callback_history.sql']) {
      const sql=await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8');
      await f.db.exec(sql.split('alter publication')[0]);
    }
    await f.asUser(f.owner);
    const read=async key=>JSON.parse((await f.db.query('select value from business_state where business_id=$1 and state_key=$2',[f.business,key])).rows[0].value);
    const tasks='state:Tarefas:cards', support='state:Atendimento:contacts', crm='gest-contact-journeys';
    const task={id:'t',source:'DOC IA',stage:'Entrada'};
    const contact={number:1,person:'Lia',stage:'Retorno agendado',returnDate:'2026-12-28',callbackTask:'t'};
    const other={...contact,number:2,callbackTask:'another'};
    await f.writeState(tasks,[task]);
    await f.writeState(support,[contact,other]);
    await f.writeState(crm,{manual:{message:'preservar'}});
    await f.writeState(tasks,[{...task,stage:'Concluída'}]);
    const contacts=await read(support);
    assert.equal(contacts[0].stage,'Resolvidos');
    assert.equal(contacts[0].returnDate,'');
    assert.deepEqual(contacts[1],other);
    const log=await read(crm);
    assert.equal(log['callback:t'].completedBy,f.owner);
    assert.equal(log.manual.message,'preservar');
    await f.writeState(tasks,[task]);
    await f.writeState(tasks,[{...task,stage:'Concluída'}]);
    assert.deepEqual(await read(crm),log);
  } finally { await f.db.close(); }
});
