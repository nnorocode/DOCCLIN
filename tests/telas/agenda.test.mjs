import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens, today } from './ambiente.mjs';
import { open, patient } from './dados.mjs';

let screens, db;
before(async () => {
  screens = await startScreens({ port: 3952 }); db = screens.backend;
  await db.seed({ 'gest-clients': [patient('p1', 'Pessoa Alfa'), patient('p2', 'Pessoa Beta')], 'gest-agenda-events': [] });
});
after(() => screens?.close());

const fill = async (page, title, client) => {
  await page.locator('.lab-create-activity').filter({ hasText: 'Adicionar' }).first().click();
  const form = page.locator('.lab-agenda-modal');
  await form.getByPlaceholder('Adicionar título').fill(title);
  await form.getByPlaceholder('Digitar responsável').fill('Dra. Teste');
  await form.getByPlaceholder('Digitar cliente').click();
  await form.getByRole('option', { name: client }).click();
  return form;
};
const events = async () => (await db.stored('gest-agenda-events')).map(item => [item.title, item.patientId]);
const until = async check => { for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 200)); } assert.fail('tempo esgotado'); };

test('dois operadores: o segundo é avisado, pode desistir ou confirmar o encaixe', async () => {
  const [owner, reception] = await Promise.all([screens.signIn('owner'), screens.signIn('reception')]);
  await Promise.all([owner, reception].map(page => open(page, 'Minha rotina', 'Agenda')));
  let second = await fill(reception, 'Segunda', 'Pessoa Beta');
  await (await fill(owner, 'Primeira', 'Pessoa Alfa')).getByRole('button', { name: 'Salvar evento' }).click();
  await reception.locator('.lab-agenda-time-grid article').filter({ hasText: 'Pessoa Alfa' }).waitFor({ state: 'attached' });
  await second.getByRole('button', { name: 'Salvar evento' }).click();
  await second.getByRole('alert').filter({ hasText: 'Pessoa Alfa' }).waitFor();
  await second.getByRole('button', { name: 'Cancelar' }).click();
  assert.deepEqual(await events(), [['Primeira', 'p1']]);

  second = await fill(reception, 'Segunda', 'Pessoa Beta');
  await second.getByRole('button', { name: 'Salvar evento' }).click();
  await second.getByRole('button', { name: 'Salvar mesmo assim' }).click();
  await until(async () => (await events()).length === 2);
  assert.deepEqual(await events(), [['Primeira', 'p1'], ['Segunda', 'p2']]);
  await owner.reload(); await open(owner, 'Minha rotina', 'Agenda');
  await owner.locator('.lab-agenda-time-grid article').filter({ hasText: 'Pessoa Beta' }).waitFor();
  assert.equal(await owner.locator('.lab-agenda-time-grid article').count(), 2);
  await owner.context().close(); await reception.context().close();
});

test('gravação ao mesmo tempo, sem a Agenda atualizada: avisa e não apaga a do colega', async () => {
  await db.seed({ 'gest-agenda-events': [] });
  const [owner, reception] = await Promise.all([screens.signIn('owner'), screens.signIn('reception')]);
  await Promise.all([owner, reception].map(page => open(page, 'Minha rotina', 'Agenda')));
  await reception.route(url => url.searchParams.has('or'), route => route.abort());
  const second = await fill(reception, 'Segunda', 'Pessoa Beta');
  await (await fill(owner, 'Primeira', 'Pessoa Alfa')).getByRole('button', { name: 'Salvar evento' }).click();
  await until(async () => (await events()).length === 1);
  await second.getByRole('button', { name: 'Salvar evento' }).click();
  await reception.getByText(/alterado por outra pessoa/).first().waitFor();
  assert.deepEqual(await events(), [['Primeira', 'p1']]);
  await reception.screenshot({ path: process.env.TELAS_FOTOS ? `${process.env.TELAS_FOTOS}/corrida.png` : undefined });
  // Depois da falha, a tela continua utilizável e mostra o que está no banco.
  await reception.unroute(url => url.searchParams.has('or'));
  await reception.locator('.lab-agenda-time-grid article').filter({ hasText: 'Pessoa Alfa' }).waitFor({ timeout: 15000 });
  assert.equal(await reception.locator('.lab-agenda-time-grid article').count(), 1);
  const again = await fill(reception, 'Segunda', 'Pessoa Beta');
  await again.getByRole('button', { name: 'Salvar evento' }).click();
  await again.getByRole('button', { name: 'Salvar mesmo assim' }).click();
  await until(async () => (await events()).length === 2);
  await owner.context().close(); await reception.context().close();
});
