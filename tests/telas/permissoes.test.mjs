import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { appointment, open, patient, stock } from './dados.mjs';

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

test('Diretor personaliza a Recepcionista na tela, e o menu, os botões e o banco obedecem', async () => {
  const owner = await screens.signIn('owner');
  await owner.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await owner.getByRole('button', { name: 'Usuários e acessos' }).click();
  const panel = owner.locator('.access-settings');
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
