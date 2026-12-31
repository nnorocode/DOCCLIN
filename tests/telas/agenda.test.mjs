import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens, today } from './ambiente.mjs';
import { appointment, open, patient } from './dados.mjs';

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

test('esticar a duração por cima de outro atendimento avisa e volta ao tamanho anterior', async () => {
  await db.seed({ 'gest-agenda-events': [
    appointment(1, 'Pessoa Alfa', 'p1', 540, { responsible: 'Dra. Lívia' }), appointment(2, 'Pessoa Beta', 'p2', 600, { responsible: 'Dra. Livia' }),
  ] });
  const page = await screens.signIn('owner');
  await open(page, 'Minha rotina', 'Agenda');
  const stretch = async slots => {
    const handle = page.getByRole('button', { name: 'Ajustar duração de Consulta 1' });
    await handle.scrollIntoViewIfNeeded();
    const card = await page.locator('.lab-agenda-time-grid article').filter({ hasText: 'Pessoa Alfa' }).boundingBox();
    const box = await handle.boundingBox(); const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const duration = (await db.stored('gest-agenda-events'))[0].durationSlots;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + slots * card.height / duration, { steps: 4 }); await page.mouse.up();
  };
  const saved = async () => (await db.stored('gest-agenda-events'))[0].durationSlots;
  await stretch(-2);
  await until(async () => await saved() === 2);
  await stretch(4);
  await page.getByText(/A duração não mudou: Dra. Lívia já tem horário às 10:00, com Pessoa Beta/).waitFor();
  await until(async () => await saved() === 2);
  await page.context().close();
});

test('homônimos com o mesmo telefone: a data de nascimento diferencia e o atendimento abre o cadastro escolhido', async () => {
  const twin = (id, birthday) => patient(id, 'Pessoa Igual', { phone: '(92) 90000-0000', birthday });
  await db.seed({ 'gest-clients': [twin('i1', '2000-01-01'), twin('i2', '2002-02-02')], 'gest-agenda-events': [] });
  const page = await screens.signIn('owner');
  await open(page, 'Minha rotina', 'Agenda');
  const form = await fill(page, 'Avaliação', 'Pessoa Igual · 02/02/2002');
  await form.getByRole('button', { name: 'Salvar evento' }).click();
  await until(async () => (await events()).length === 1);
  assert.deepEqual(await events(), [['Avaliação', 'i2']]);
  await page.locator('.lab-agenda-time-grid article').filter({ hasText: 'Pessoa Igual' }).getByRole('button', { name: /Abrir atendimento/ }).click();
  await page.getByText('Nascimento').first().waitFor();
  assert.match(await page.locator('main.v2-page').innerText(), /Nascimento\s+02\/02\/2002/);
  await page.context().close();
});
