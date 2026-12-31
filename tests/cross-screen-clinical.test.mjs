import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fullDatabaseFixture, clinicalRecord } from './full-database-fixture.mjs';

const ana = { id: 'p-ana-1', name: 'Ana Fictícia', status: 'Ativo' };
const homonym = { id: 'p-ana-2', name: 'Ana Fictícia', status: 'Ativo' };
const appointment = { id: 101, patientId: ana.id, client: ana.name, date: '2099-01-05', startMinutes: 540, durationSlots: 4, eventType: 'consulta', status: 'confirmed', service: 'Limpeza' };
const other = { ...appointment, id: 102, patientId: homonym.id, startMinutes: 600 };
const stock = [['s1', 'Resina', 'Produto', '10', '', 'R$ 5,00', 'Ativo', 'L1', '2099-01-01'], ['s2', 'Luva', 'Produto', '50', '', 'R$ 1,00', 'Ativo', 'L2', '2099-01-01']];
const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function clinic() {
  const f = await fullDatabaseFixture();
  await f.write('gest-clients', [ana, homonym]);
  await f.write('gest-agenda-events', [appointment, other]);
  await f.write('gest-stock-records', stock);
  await f.write('state:Tarefas:cards', []);
  const record = clinicalRecord(ana.id, ana.name);
  const encounter = (extra = {}) => ({
    id: randomUUID(), appointmentId: '101', service: 'Limpeza', coverage: { kind: 'Particular' }, installments: 2, paymentMethod: 'Pix',
    products: [], returnDate: '', order: { lines: [{ id: 'l1', name: 'Limpeza', quantity: 1, price: 150.01, cost: 0 }], materials: [] }, ...extra,
  });
  const open = async () => { const row = await f.one('select data,version from public.clinical_records where business_id=$1 and patient_id=$2', [f.business, ana.id]); return row ?? { data: record, version: 0 }; };
  const finalize = async (value) => {
    let { data, version } = await open();
    if (!version) ({ version, data } = (await f.one('select public.save_clinical_record($1,$2,$3,0) as r', [f.business, ana.id, record])).r);
    return (await f.one('select public.finalize_encounter($1,$2,$3,$4,$5) as r', [f.business, ana.id, data, value, version])).r;
  };
  return { ...f, encounter, finalize };
}

for (const role of ['owner', 'admin', 'dentist']) {
  test(`${role}: consulta concluída chega a Agenda, Prontuário, Estoque, Financeiro e Tarefas uma única vez`, async () => {
    const f = await clinic();
    try {
      await f.asUser(f.users[role]);
      const value = f.encounter({ returnDate: day(30) });
      value.order.materials = [{ id: 's1', quantity: 2.5 }];
      const first = await f.finalize(value);
      assert.equal(first.already_finalized, false);
      assert.equal((await f.finalize(value)).already_finalized, true);

      const agenda = await f.stored('gest-agenda-events');
      assert.equal(agenda.find(e => e.id === 101).status, 'completed');
      assert.deepEqual(agenda.find(e => e.id === 102), other);
      assert.equal(first.data.encounters.length, 1);
      const saved = await f.stored('gest-stock-records');
      assert.equal(Number(saved[0][3]), 7.5);
      assert.deepEqual(saved[1], stock[1]);
      const tasks = await f.stored('state:Tarefas:cards');
      assert.deepEqual(tasks.map(t => [t.id, t.due]), [[`return-${value.id}`, value.returnDate]]);
      const ledger = await f.ledger();
      assert.equal(ledger.length, 1);
      assert.equal(ledger[0].cents, 15001);
      assert.deepEqual(ledger[0].data.installments.map(i => i.amountCents), [7500, 7501]);
      assert.equal(ledger[0].data.directCostCents, 1250);
    } finally { await f.db.close(); }
  });
}

test('falha no estoque não deixa consulta, prontuário, tarefa ou cobrança pela metade', async () => {
  const f = await clinic();
  try {
    const value = f.encounter({ returnDate: day(30) });
    value.order.materials = [{ id: 's1', quantity: 11 }];
    await assert.rejects(f.finalize(value), /Saldo insuficiente/);
    assert.deepEqual(await f.stored('gest-agenda-events'), [appointment, other]);
    assert.deepEqual(await f.stored('gest-stock-records'), stock);
    assert.deepEqual(await f.stored('state:Tarefas:cards'), []);
    assert.deepEqual(await f.ledger(), []);
  } finally { await f.db.close(); }
});

test('homônimos: atendimento não conclui a consulta do outro paciente', async () => {
  const f = await clinic();
  try {
    await assert.rejects(f.finalize(f.encounter({ appointmentId: '102' })), /Agendamento inválido/);
    assert.equal((await f.stored('gest-agenda-events')).find(e => e.id === 102).status, 'confirmed');
  } finally { await f.db.close(); }
});

test('consulta finalizada não pode ser apagada, reaberta ou trocada de paciente, e o paciente não some', async () => {
  const f = await clinic();
  try {
    await f.finalize(f.encounter());
    const done = await f.stored('gest-agenda-events');
    for (const change of [[other], [appointment, other], [{ ...done[0], patientId: homonym.id }, other]]) {
      await assert.rejects(f.write('gest-agenda-events', change), /finalizado não pode/);
    }
    await assert.rejects(f.write('gest-clients', [homonym]), /prontuário não pode ser excluído/);
    await f.write('gest-agenda-events', [...done, { ...appointment, id: 103, status: 'pending' }]);
  } finally { await f.db.close(); }
});

test('baixa e estorno da parcela aparecem no prontuário sem mexer no estoque', async () => {
  const f = await clinic();
  try {
    const value = f.encounter();
    value.order.materials = [{ id: 's1', quantity: 1 }];
    await f.finalize(value);
    const [entry] = await f.ledger();
    const settle = async (action, version) => (await f.one('select public.settle_financial_installment($1,$2,$3,$4,$5) as r', [f.business, entry.id, entry.data.installments[0].id, action, version])).r;
    const encounter = async () => (await f.one('select data from public.clinical_records where patient_id=$1', [ana.id])).data.encounters[0];
    const paid = await settle('settle', entry.version);
    assert.ok((await encounter()).paidDates['1']);
    await settle('cancel', paid.version);
    assert.equal((await encounter()).paidDates['1'], undefined);
    assert.equal(Number((await f.stored('gest-stock-records'))[0][3]), 9);
  } finally { await f.db.close(); }
});

for (const [label, change] of [['com retorno', { returnDate: day(30) }], ['com material', {}], ['sem retorno nem material', {}]]) {
  test(`dentista com permissões padrão finaliza consulta ${label}, sem ganhar acesso a Estoque ou Tarefas`, async () => {
    const f = await clinic();
    try {
      await f.asUser(f.users.dentist);
      const value = f.encounter(change);
      if (label === 'com material') value.order.materials = [{ id: 's1', quantity: 1 }];
      assert.equal((await f.finalize(value)).already_finalized, false);
      assert.ok(!(await f.one("select current_setting('docclin.workflow',true) as flow")).flow);
      await assert.rejects(f.write('gest-stock-records', []), /Permission denied/);
      await assert.rejects(f.write('state:Tarefas:cards', []), /Permission denied/);
      assert.equal(await f.visible('gest-stock-records'), null);
      assert.equal(await f.visible('state:Tarefas:cards'), null);
    } finally { await f.db.close(); }
  });
}

test('recepcionista com Financeiro liberado dá baixa em parcela de consulta sem ganhar acesso ao Prontuário', async () => {
  const f = await clinic();
  try {
    await f.finalize(f.encounter());
    const { id } = await f.one('select id from public.business_members where user_id=$1', [f.users.reception]);
    await f.one("select public.set_member_permissions($1,'reception',true,$2)", [id, { agenda: true, clients: true, finance: true }]);
    const [entry] = await f.ledger();
    await f.asUser(f.users.reception);
    const settle = (action, version) => f.one('select public.settle_financial_installment($1,$2,$3,$4,$5) as r', [f.business, entry.id, entry.data.installments[0].id, action, version]);
    const { r } = await settle('settle', entry.version);
    assert.equal(r.data.installments[0].status, 'paid');
    assert.equal((await f.one('select count(*)::int n from public.clinical_records')).n, 0);
    await assert.rejects(f.one('select public.save_clinical_record($1,$2,$3,1)', [f.business, ana.id, clinicalRecord(ana.id, ana.name)]), /Permission denied/);
  } finally { await f.db.close(); }
});

test('perfil sem edição no Prontuário continua impedido de finalizar', async () => {
  const f = await clinic();
  try {
    const { id } = await f.one('select id from public.business_members where user_id=$1', [f.users.dentist]);
    await f.one("select public.set_member_permissions($1,'employee',true,$2)", [id, { agenda: true, clients: true, clinical: true, 'clinical:create': false, 'clinical:edit': false }]);
    await f.asUser(f.users.dentist);
    await assert.rejects(f.finalize(f.encounter()), /não permite/);
  } finally { await f.db.close(); }
});
