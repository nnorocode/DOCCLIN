import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fullDatabaseFixture } from './full-database-fixture.mjs';
import { defaultPermissions } from '../lib/access-control.ts';

// Regras descritas no manual do sistema, conferidas com todas as migrações.
const denied = /Permission denied|não permite|Acesso negado|permission denied/;
const tasks = 'state:Tarefas:cards', support = 'state:Atendimento:contacts', journeys = 'gest-contact-journeys', orders = 'state:Ordens de Serviço:records';
const grant = async (f, user, role, modules) => {
  const { id } = await f.one('select id from public.business_members where user_id=$1', [f.users[user]]);
  await f.asUser(f.users.owner);
  await f.one('select public.set_member_permissions($1,$2,true,$3)', [id, role, { ...defaultPermissions(role), ...modules }]);
  await f.asUser(f.users[user]);
};

test('duas pessoas marcando ao mesmo tempo: a segunda gravação é recusada e nenhum horário se perde', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write('gest-agenda-events', [{ id: 1, client: 'Pessoa A' }]);
    const save = (value, version) => f.one('select public.write_business_state($1,$2,$3,$4) as r', [f.business, 'gest-agenda-events', JSON.stringify(value), version]);
    await f.asUser(f.users.reception);
    await save([{ id: 1, client: 'Pessoa A' }, { id: 2, client: 'Pessoa B' }], 1);
    await f.asUser(f.users.dentist);
    await assert.rejects(save([{ id: 1, client: 'Pessoa A' }, { id: 3, client: 'Pessoa C' }], 1), /alterado por outra pessoa/);
    assert.deepEqual((await f.stored('gest-agenda-events')).map(item => item.id), [1, 2]);
  } finally { await f.db.close(); }
});

for (const [label, modules] of [['com Tarefas, Mensagens e CRM', { tasks: true, support: true, crm: true }], ['só com Tarefas', { tasks: true, support: false, crm: false }]]) {
  test(`recepcionista ${label} conclui o retorno e atualiza Mensagens e CRM uma única vez`, async () => {
    const f = await fullDatabaseFixture();
    try {
      const task = { id: 't', source: 'DOC IA', stage: 'Entrada', due: '2026-12-01' };
      await f.write(tasks, [task]);
      await f.write(support, [{ number: 1, person: 'Pessoa A', stage: 'Retorno agendado', callbackTask: 't' }, { number: 2, person: 'Pessoa B', stage: 'Retorno agendado', callbackTask: 'x' }]);
      await f.write(journeys, { manual: { message: 'preservar' } });
      await grant(f, 'reception', 'reception', modules);
      await f.write(tasks, [{ ...task, stage: 'Concluída' }]);
      assert.deepEqual((await f.stored(support)).map(item => item.stage), ['Resolvidos', 'Retorno agendado']);
      const history = await f.stored(journeys);
      assert.equal(history['callback:t'].completedBy, f.users.reception);
      assert.equal(history.manual.message, 'preservar');
      await f.write(tasks, [task]);
      await f.write(tasks, [{ ...task, stage: 'Concluída' }]);
      assert.deepEqual(await f.stored(journeys), history);
    } finally { await f.db.close(); }
  });
}

test('concluir o retorno não abre Mensagens nem CRM para quem só tem Tarefas', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write(support, [{ number: 1, person: 'Pessoa A' }]);
    await f.write(journeys, { manual: {} });
    await grant(f, 'reception', 'reception', { tasks: true, support: false, crm: false });
    await f.write(tasks, [{ id: 'a', stage: 'Entrada' }]);
    for (const key of [support, journeys]) {
      assert.equal(await f.visible(key), null, key);
      await assert.rejects(f.write(key, []), denied);
    }
  } finally { await f.db.close(); }
});

test('acesso revogado para na hora, e o novo convite volta só com as permissões do perfil', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write('state:Financeiro:banks', [{ id: 'b' }]);
    await f.write('gest-clients', [{ id: 'p1', name: 'Pessoa fictícia' }]);
    await grant(f, 'reception', 'reception', { finance: true });
    assert.deepEqual(await f.visible('state:Financeiro:banks'), [{ id: 'b' }]);
    const { id } = await f.one('select id from public.business_members where user_id=$1', [f.users.reception]);
    await f.asUser(f.users.owner);
    await f.one("select public.set_member_permissions($1,'reception',false,$2)", [id, { finance: true }]);
    await f.asUser(f.users.reception);
    assert.equal(await f.visible('gest-clients'), null);
    await assert.rejects(f.write('gest-clients', []), denied);

    await f.db.exec('reset role');
    const { ok } = await f.one("select public.prepare_clinic_reinvite($1,'reception@example.invalid','reception',$2,'Recepção') as ok", [f.business, f.users.owner]);
    assert.equal(ok, true);
    await f.asUser(f.users.reception);
    assert.equal(await f.visible('gest-clients'), null, 'o convite pendente ainda não dá acesso');
    const { info } = await f.one('select public.clinic_invitation() as info');
    await f.one('select public.clinic_invitation($1) as ok', [info.id]);
    assert.equal((await f.visible('gest-clients')).length, 1);
    assert.equal(await f.visible('state:Financeiro:banks'), null, 'sobrou permissão do acesso anterior');
  } finally { await f.db.close(); }
});

test('venda em três parcelas: baixa, conciliação e estorno afetam só a parcela escolhida', async () => {
  const f = await fullDatabaseFixture();
  const reconciled = 'state:Financeiro:bank-reconciled';
  try {
    await f.write('state:Configurações:integrations', { sales: true });
    await f.write('state:Propostas:records', [['p1', 'Tratamento', 'Serviço', '2026-12-10', '100,00', 'Ativo']]);
    await f.one("select public.convert_proposal_to_sale($1,'p1','Cliente fictício','Pix',3,'100,00') as r", [f.business]);
    const sale = async () => (await f.ledger()).find(row => row.source === 'sale');
    const move = async (index, action) => { const row = await sale(); await f.one('select public.settle_financial_installment($1,$2,$3,$4,$5) as r', [f.business, row.id, row.data.installments[index].id, action, row.version]); };
    const parts = (await sale()).data.installments;
    assert.equal(parts.length, 3);
    assert.equal(parts.reduce((sum, part) => sum + part.amountCents, 0), 10000);
    await move(0, 'settle'); await move(1, 'settle');
    await f.write(reconciled, [parts[0].id, parts[1].id]);
    await move(1, 'cancel');
    const after = (await sale()).data.installments;
    assert.equal(after[0].status, 'paid');
    assert.notEqual(after[1].status, 'paid');
    assert.notEqual(after[2].status, 'paid');
    assert.deepEqual(await f.stored(reconciled), [parts[0].id]);
  } finally { await f.db.close(); }
});

test('ordem de serviço sem saldo não muda nada, e duas ordens não usam o mesmo último item', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write('gest-stock-records', [['s1', 'Resina', 'Produto', '1', '', 'R$ 5,00', 'Ativo', 'L1', '2099-01-01']]);
    const order = (id, state) => [id, 'Reparo', 'Manutenção', '2026-12-13', 'R$ 50,00', state, '0', '1', 'Cliente fictício', '0', '0', 'Pessoa fictícia'];
    const [a, b] = [randomUUID(), randomUUID()];
    await f.write(orders, [order(a, 'Aberta'), order(b, 'Aberta')]);
    const complete = (id, quantity) => f.one('select public.complete_work_order($1,$2,$3,$4,$5) as r', [f.business, JSON.stringify(order(id, 'Concluída')), JSON.stringify(order(id, 'Aberta')), {}, JSON.stringify([{ id: 's1', quantity }])]);
    await assert.rejects(complete(a, '2'), /Saldo insuficiente/);
    assert.equal((await f.stored('gest-stock-records'))[0][3], '1');
    assert.deepEqual(await f.ledger(), []);
    await complete(a, '1');
    await assert.rejects(complete(b, '1'), /Saldo insuficiente/);
    assert.equal(Number((await f.stored('gest-stock-records'))[0][3]), 0);
    assert.equal((await f.ledger()).length, 1);
    assert.equal((await f.stored(orders)).find(row => row[0] === b)[5], 'Aberta');
  } finally { await f.db.close(); }
});

test('limites do plano valem no banco, sem travar a edição de quem já está no limite', async () => {
  const f = await fullDatabaseFixture({ plan: 'pro' });
  try {
    const people = Array.from({ length: 5000 }, (_, index) => ({ id: `p${index}`, name: `Pessoa ${index}` }));
    await f.write('gest-clients', people);
    await assert.rejects(f.write('gest-clients', [...people, { id: 'extra', name: 'Extra' }]), /Limite de pacientes/);
    await f.write('gest-clients', people.with(0, { id: 'p0', name: 'Nome corrigido' }));
    assert.equal((await f.stored('gest-clients'))[0].name, 'Nome corrigido');
  } finally { await f.db.close(); }
});
