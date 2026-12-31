import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { appointment, open, patient } from './dados.mjs';

let screens, db;
before(async () => {
  screens = await startScreens({ port: 3961 }); db = screens.backend;
  await db.seed({
    'gest-clients': [patient('jose', 'José Ávila'), patient('maria', 'Maria Teste')],
    'gest-agenda-events': [appointment(1, 'José Ávila', 'jose', 540), appointment(2, 'Maria Teste', 'maria', 600, { status: 'canceled' })],
    'state:Atendimento:contacts': ['Responder hoje', 'Responder hoje', 'Resolvidos'].map((stage, index) => ({ number: index + 1, person: `Contato ${index + 1}`, phone: '', subject: 'Dúvida', channel: 'WhatsApp', updated: 'Agora', owner: 'Equipe', stage, createdAt: '2026-01-05T12:00:00Z', priority: 'Normal', returnDate: '' })),
  });
});
after(() => screens?.close());

test('Início: mostra o dia, conta as pendências e cada pendência abre a tela certa', async () => {
  const page = await screens.signIn('owner');
  const day = page.locator('.lab-timeline-list');
  await day.getByText('José Ávila').waitFor();
  assert.match(await day.locator('article').filter({ hasText: 'Maria Teste' }).innerText(), /Cancelado/);
  const pending = page.getByRole('button', { name: /^Contatos a responder/ });
  await pending.locator('b', { hasText: /^2$/ }).waitFor();
  await pending.click();
  await page.getByRole('heading', { name: 'Mensagens' }).waitFor();
  await page.getByRole('button', { name: /^A responder: 2/ }).waitFor();
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Busca: acha paciente sem acento, abre a ficha certa e respeita o perfil', async () => {
  const [owner, reception] = await Promise.all([screens.signIn('owner'), screens.signIn('reception')]);
  const search = page => page.getByRole('search').locator('input');
  const results = page => page.getByLabel('Resultados da pesquisa');
  await search(owner).fill('jose avila');
  await results(owner).getByRole('button', { name: /José Ávila/ }).click();
  await owner.getByRole('heading', { name: 'José Ávila' }).first().waitFor();
  assert.equal(await search(owner).inputValue(), '');
  await search(owner).fill('financeiro');
  await search(owner).press('Enter');
  await owner.getByRole('heading', { name: 'Financeiro' }).first().waitFor();
  await search(reception).fill('financeiro');
  await results(reception).waitFor();
  assert.equal(await results(reception).getByRole('button', { name: /Financeiro/ }).count(), 0);
  assert.deepEqual([...owner.problems, ...reception.problems], []);
  await Promise.all([owner, reception].map(page => page.context().close()));
});

test('Investimentos: calcula a meta, sugere o valor mensal e guarda as premissas', async () => {
  const page = await screens.signIn('owner');
  await open(page, null, 'Investimentos');
  await page.getByRole('button', { name: 'Licença-maternidade' }).click();
  const field = name => page.locator('.investment-form label').filter({ hasText: name }).locator('input');
  const fill = async values => { for (const [name, value] of Object.entries(values)) await field(name).fill(value); };
  await fill({ 'Tempo de licença': '6', 'Pró-labore': '4000', 'Em quanto tempo': '12', 'Quanto dinheiro': '0', 'Quanto você pode guardar': '1000', 'Rentabilidade': '0' });
  const metrics = page.locator('.investment-metrics');
  const text = async () => (await metrics.innerText()).replace(/\s/g, ' ');
  // Sem juros: 6 x R$ 4.000 em 12 meses pedem R$ 2.000 por mês; R$ 1.000 por mês chegam a R$ 12.000.
  await metrics.getByText(/2\.000/).first().waitFor();
  assert.match(await text(), /R\$ 24\.000.*R\$ 12\.000.*R\$ 2\.000\/mês/);
  await page.waitForTimeout(800);
  await page.reload();
  await open(page, null, 'Investimentos');
  await metrics.getByText(/2\.000/).first().waitFor();
  assert.match(await text(), /R\$ 24\.000.*R\$ 12\.000.*R\$ 2\.000\/mês/);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Primeiros passos: cada etapa abre a sua área', async () => {
  const page = await screens.signIn('owner');
  for (const [step, title] of [['Configure o estoque', 'Estoque'], ['Organize clientes', 'Pacientes'], ['Comece a operar', 'Agenda']]) {
    await page.getByRole('button', { name: 'Primeiros passos', exact: true }).first().click();
    await page.locator('.first-steps-grid').getByRole('button', { name: new RegExp(step) }).click();
    const close = page.getByRole('dialog', { name: /^Tutorial de/ }).getByRole('button', { name: /Fechar|Pular/ }).first();
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.locator('.v2-content').getByRole('heading', { name: title }).first().waitFor();
  }
  assert.deepEqual(page.problems, []);
  await page.context().close();
});
