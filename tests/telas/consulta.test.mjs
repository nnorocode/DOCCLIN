import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { appointment, open, patient, service, stock } from './dados.mjs';

const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
let screens, db;
before(async () => {
  screens = await startScreens({ port: 3951 }); db = screens.backend;
  await db.seed({
    'gest-clients': [patient('p1', 'Pessoa Alfa'), patient('p2', 'Pessoa Alfa', { phone: '(92) 90000-0002' })],
    'gest-catalog-records': [service('c1', 'Limpeza', 'R$ 200,00')],
    'gest-stock-records': [stock('s1', 'Resina', '20', 'R$ 5,00', 'L1')],
    'gest-agenda-events': [appointment(1, 'Pessoa Alfa', 'p1', 540), appointment(2, 'Pessoa Alfa', 'p1', 600), appointment(3, 'Pessoa Alfa', 'p2', 660, { date: tomorrow })],
  });
});
after(() => screens?.close());

const openAppointment = async (page, minutes) => {
  await open(page, 'Minha rotina', 'Agenda');
  await page.locator('.lab-agenda-time-grid article').filter({ hasText: minutes }).getByRole('button', { name: /Abrir atendimento/ }).click();
  await page.getByRole('button', { name: 'Pagamento', exact: true }).click();
};
const finish = async page => {
  await page.getByRole('button', { name: 'Confirmar e lançar no sistema' }).click();
  await page.getByText('Atendimento finalizado e salvo.').waitFor();
};

test('dentista finaliza com cobrança e retorno; Diretor vê o mesmo valor em cada tela', async () => {
  const dentist = await screens.signIn('dentist');
  await openAppointment(dentist, '09:00 –');
  const order = dentist.locator('.clinical-order');
  await order.getByRole('button', { name: /Selecione/ }).click();
  await dentist.getByRole('option', { name: 'Limpeza', exact: true }).click();
  await order.getByRole('button', { name: 'Adicionar à comanda' }).click();
  await dentist.getByRole('textbox', { name: 'Próximo retorno' }).fill('2099-01-15');
  await dentist.getByRole('button', { name: 'Revisar e finalizar atendimento' }).click();
  assert.equal(await dentist.getByText('Nenhum valor será lançado').count(), 0);
  await finish(dentist);

  const [entry, ...others] = await db.admin('select id,amount_cents::int as cents,data,version from public.financial_transactions');
  assert.equal(others.length, 0);
  assert.equal(entry.cents, 20000);
  assert.equal((await db.stored('gest-agenda-events')).find(item => item.id === 1).status, 'completed');

  const owner = await screens.signIn('owner');
  await open(owner, 'Gestão', 'Financeiro');
  await owner.getByText('Contas a receber').first().waitFor();
  assert.match(await owner.locator('main.v2-page').innerText(), /Contas a receber\s+R\$\s200,00/);
  await open(owner, 'Minha rotina', 'Tarefas');
  await owner.getByText('Agendar retorno de Pessoa Alfa').waitFor();

  // Recebimento: o total aparece só para o paciente atendido, não para o homônimo.
  await db.as(db.users.owner, 'select public.settle_financial_installment($1,$2,$3,$4,$5)', [db.business, entry.id, entry.data.installments[0].id, 'settle', entry.version]);
  await owner.reload();
  await open(owner, 'Atendimento', 'Pacientes');
  await owner.locator('.client-directory-table tbody tr').filter({ hasText: 'R$ 200,00' }).waitFor();
  const totals = await owner.locator('.client-directory-table tbody tr').evaluateAll(rows => rows.map(row => row.children[5].textContent.replace('\u00a0', ' ')));
  assert.deepEqual(totals, ['R$ 200,00', 'R$ 0,00']);
  assert.deepEqual([...dentist.problems, ...owner.problems], []);
  await dentist.context().close(); await owner.context().close();
});

test('atendimento sem valor avisa que nada irá para o Financeiro, e o material sai do Estoque', async () => {
  const owner = await screens.signIn('owner');
  await openAppointment(owner, '10:00 –');
  await owner.locator('input[list=clinical-stock-products]').fill('Resina');
  await owner.getByRole('button', { name: 'Revisar e finalizar atendimento' }).click();
  await owner.getByText(/Nenhum valor será lançado no Financeiro\. Limpeza custa R\$\s200,00/).waitFor();
  const before = (await db.admin('select id from public.financial_transactions')).length;
  await finish(owner);
  assert.equal((await db.admin('select id from public.financial_transactions')).length, before);
  assert.equal(Number((await db.stored('gest-stock-records'))[0][3]), 19);
  await owner.context().close();
});

test('cartão do paciente mostra o próximo horário real', async () => {
  const reception = await screens.signIn('reception');
  await open(reception, 'Atendimento', 'Pacientes');
  assert.equal(await reception.locator('.client-directory-table tbody tr td:nth-child(6)').first().innerText(), '—');
  await reception.getByRole('button', { name: /grade/i }).first().click();
  const cards = await reception.locator('.client-grid-card').allInnerTexts();
  assert.equal(cards.length, 2);
  assert.match(cards[0], /Retorno\s+A definir/);
  assert.match(cards[1], new RegExp(`Retorno\\s+${tomorrow.split('-').reverse().join('/')}, 11:00`));
  await reception.context().close();
});
