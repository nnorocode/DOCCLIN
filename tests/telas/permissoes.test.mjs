import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { appointment, open, patient, stock } from './dados.mjs';

const emptyRecord = (patientId, patientName) => ({ patientId, patientName, allergies: [], conditions: [], medicines: [], anamnesis: "", complementaryForm: "", planTitle: "", planEndDate: "", encounters: [], steps: [], documents: [], dentalNotes: {}, dentalSurfaces: {}, facialNotes: {}, mappedTeeth: [], mappedRegions: [], coverage: { kind: 'Particular', insurer: '', category: '', authorization: '' } });
let screens, db;
before(async () => {
  screens = await startScreens({ port: 3954 }); db = screens.backend;
  await db.seed({ 'gest-clients': [patient('p1', 'Pessoa Alfa')], 'gest-stock-records': [stock('s1', 'Resina', '20', 'R$ 5,00', 'L1')], 'gest-agenda-events': [appointment(1, 'Pessoa Alfa', 'p1', 540)] });
});
after(() => screens?.close());

const menu = async page => {
  const sections = await page.locator('nav').getByRole('button').allInnerTexts();
  const items = new Set(sections);
  for (const section of ['Minha rotina', 'Atendimento', 'Comercial', 'Operação', 'Gestão', 'Equipe']) {
    if (!sections.includes(section)) continue;
    await page.locator('nav').getByRole('button', { name: section, exact: true }).first().click();
    for (const item of await page.locator('nav').getByRole('button').allInnerTexts()) items.add(item);
  }
  return items;
};

const users = async owner => {
  await owner.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await owner.getByRole('button', { name: 'Usuários e acessos' }).click();
  return owner.locator('.access-settings');
};

test('Diretor personaliza a Recepcionista na tela, e o menu, os botões e o banco obedecem', async () => {
  const owner = await screens.signIn('owner');
  const panel = await users(owner);
  await panel.getByRole('button', { name: /clinica@example/ }).click();
  await owner.getByRole('option', { name: /reception@example/ }).click();
  for (const group of await panel.locator('.access-groups details summary').all()) await group.click();
  const module = name => panel.locator('.access-submodule').filter({ hasText: new RegExp(`^${name}`) }).first();
  await module('Estoque').locator('input').first().check();
  await module('Tarefas').locator('input').first().uncheck();
  for (const action of ['Cadastrar', 'Editar', 'Excluir']) await panel.getByLabel(`${action} · Estoque`).uncheck();
  await panel.getByLabel('Excluir · Agenda').uncheck();
  await panel.getByRole('button', { name: 'Salvar acessos' }).click();
  await panel.getByText('Permissões salvas.').waitFor();

  const reception = await screens.signIn('reception');
  const items = await menu(reception);
  assert.ok(items.has('Estoque') && items.has('Agenda'));
  for (const hidden of ['Financeiro', 'Vendas', 'Tarefas', 'Relatórios']) assert.ok(!items.has(hidden), hidden);
  await open(reception, 'Operação', 'Estoque');
  await reception.locator('tbody tr').filter({ hasText: 'Resina' }).waitFor();
  const add = reception.getByRole('button', { name: 'Adicionar produto' });
  assert.ok(await add.count() === 0 || await add.isDisabled(), 'quem só visualiza não cadastra');
  await open(reception, 'Minha rotina', 'Agenda');
  await reception.locator('.lab-agenda-time-grid article').first().dblclick();
  await reception.locator('.lab-agenda-modal').waitFor();
  assert.equal(await reception.getByRole('button', { name: 'Excluir atividade' }).count(), 0);
  const save = (key, value) => db.as(db.users.reception, 'select public.write_business_state($1,$2,$3,(select version from public.business_state where business_id=$1 and state_key=$2))', [db.business, key, JSON.stringify(value)]);
  await assert.rejects(save('gest-stock-records', []), /não permite/);
  await assert.rejects(save('gest-agenda-events', []), /não permite/);
  assert.deepEqual(reception.problems, []);

  await panel.getByRole('button', { name: 'Remover acesso' }).first().click();
  await owner.locator('dialog[open]').getByRole('button', { name: 'Remover acesso' }).click();
  await panel.getByText('Acesso removido.').waitFor();
  await reception.reload();
  await reception.getByText(/Seu acesso a esta clínica foi removido/).waitFor();
  assert.equal(await reception.getByText('Pessoa Alfa').count(), 0);
});

test('Dentista com Financeiro e sem Prontuário: abre um, não abre o outro, e o Administrador não é personalizável', async () => {
  const member = db.users.dentist;
  await db.admin('insert into public.clinical_records(business_id,patient_id,data) values($1,$2,$3)', [db.business, 'p1', emptyRecord('p1', 'Pessoa Alfa')]);
  const readable = async () => (await db.as(member, 'select id from public.clinical_records where business_id=$1', [db.business])).length;
  assert.equal(await readable(), 1);
  const owner = await screens.signIn('owner');
  const panel = await users(owner);
  await panel.getByRole('button', { name: /@example/ }).first().click();
  await owner.getByRole('option', { name: /admin@example/ }).click();
  for (const group of await panel.locator('.access-groups details summary').all()) await group.click();
  assert.equal(await panel.locator('.access-groups input:enabled').count(), 0, 'Administrador tem tudo, sem personalização');
  await panel.getByRole('button', { name: /@example/ }).first().click();
  await owner.getByRole('option', { name: /employee@example/ }).click();
  await panel.getByRole('button', { name: /employee@example/ }).waitFor();
  for (const group of await panel.locator('.access-groups details summary').all()) await group.click();
  const module = name => panel.locator('.access-submodule').filter({ hasText: new RegExp(`^${name}`) }).first();
  await module('Financeiro').locator('input').first().check();
  await module('Consultas e prontuário').locator('input').first().uncheck();
  await panel.getByRole('button', { name: 'Salvar acessos' }).click();
  await panel.getByText('Permissões salvas.').waitFor();

  const dentist = await screens.signIn('dentist');
  const items = await menu(dentist);
  assert.ok(items.has('Financeiro') && !items.has('Vendas'), [...items].join());
  await open(dentist, 'Minha rotina', 'Agenda');
  const card = dentist.locator('.lab-agenda-time-grid article').first();
  await card.waitFor();
  await card.getByRole('button', { name: /Abrir atendimento/ }).click();
  await dentist.getByText('Solicite acesso ao prontuário.').waitFor();
  assert.ok(await card.isVisible(), 'continua na Agenda');
  assert.equal(await readable(), 0);
  await open(dentist, 'Gestão', 'Financeiro');
  await dentist.getByRole('button', { name: 'A receber', exact: true }).click();
  await dentist.getByText('Agenda de vencimentos').waitFor();
  assert.deepEqual(dentist.problems, []);
});
