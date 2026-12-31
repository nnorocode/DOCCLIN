import test from 'node:test';
import assert from 'node:assert/strict';
import { fullDatabaseFixture, clinicalRecord } from './full-database-fixture.mjs';
import { appModules, defaultPermissions } from '../lib/access-control.ts';

const denied = /Permission denied|não permite|Acesso negado|permission denied/;
const roles = { dentist: 'employee', reception: 'reception' };

test('permissões padrão da tela e do banco são iguais para os quatro perfis', async () => {
  const f = await fullDatabaseFixture();
  try {
    for (const [user, role] of Object.entries({ owner: 'owner', admin: 'admin', ...roles })) {
      await f.asUser(f.users[user]);
      const expected = defaultPermissions(role);
      for (const [module] of appModules) {
        const { ok } = await f.one('select private.module_allowed($1,$2) as ok', [f.business, module]).catch(() => ({ ok: null }));
        assert.equal(ok, expected[module], `${user}: ${module}`);
      }
    }
  } finally { await f.db.close(); }
});

test('perfis restritos não leem nem gravam telas bloqueadas, e perdem o acesso na revogação', async () => {
  const f = await fullDatabaseFixture();
  try {
    const samples = { inventory: ['gest-stock-records', [['s', 'Item']]], sales: ['state:Vendas:records', []], finance: ['state:Financeiro:banks', [{ id: 'b' }]], agenda: ['gest-agenda-events', [{ id: 1 }]] };
    for (const [key, value] of Object.values(samples)) await f.write(key, value);
    for (const user of Object.keys(roles)) {
      await f.asUser(f.users[user]);
      for (const module of ['inventory', 'sales', 'finance']) {
        assert.equal(await f.visible(samples[module][0]), null, `${user} lê ${module}`);
        await assert.rejects(f.write(samples[module][0], []), denied);
      }
      assert.deepEqual(await f.visible('gest-agenda-events'), [{ id: 1 }]);
    }
    await f.asUser(f.users.reception);
    const { id } = await f.one('select id from public.business_members where user_id=$1', [f.users.reception]);
    await f.asUser(f.users.admin);
    await f.one("select public.set_member_permissions($1,'reception',true,$2)", [id, { agenda: false, clients: true }]);
    await f.asUser(f.users.reception);
    assert.equal(await f.visible('gest-agenda-events'), null);
    await assert.rejects(f.write('gest-agenda-events', []), denied);
  } finally { await f.db.close(); }
});

test('outra clínica não lê nem altera agenda, pacientes, prontuário ou financeiro', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write('gest-clients', [{ id: 'p1', name: 'Pessoa fictícia' }]);
    await f.one('select public.save_clinical_record($1,$2,$3,0)', [f.business, 'p1', clinicalRecord('p1', 'Pessoa fictícia')]);
    await f.asUser(f.other.owner);
    for (const table of ['business_state', 'clinical_records', 'encounters', 'financial_transactions', 'business_members']) {
      assert.equal((await f.one(`select count(*)::int n from public.${table} where business_id=$1`, [f.business])).n, 0, table);
    }
    await assert.rejects(f.one('select public.write_business_state($1,$2,$3,1)', [f.business, 'gest-clients', '[]']), denied);
  } finally { await f.db.close(); }
});
