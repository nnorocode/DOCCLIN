import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';

let screens, db;
before(async () => { screens = await startScreens({ port: 3960 }); db = screens.backend; });
after(() => screens?.close());
const settings = async (page, tab) => {
  await page.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  if (tab) await page.locator('.settings-modern-tabs').getByRole('button', { name: tab, exact: true }).click();
};

test('Negócio: salva os dados da clínica, Cancelar desfaz e o plano aparece certo em Plano e na Loja', async () => {
  const page = await screens.signIn('owner');
  await settings(page, 'Negócio');
  const field = name => page.locator('.settings-form-field').filter({ hasText: name }).locator('input').first();
  await field('Nome do negócio').fill('Clínica Sorriso Teste');
  await field('CPF/CNPJ').fill('00.000.000/0001-00');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.getByText('Alterações salvas com sucesso.').waitFor();
  await field('Nome do negócio').fill('Outro nome');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  assert.equal(await field('Nome do negócio').inputValue(), 'Clínica Sorriso Teste');
  await page.reload();
  await settings(page, 'Negócio');
  await page.waitForFunction(() => document.querySelector('.settings-form-field input').value === 'Clínica Sorriso Teste');
  assert.equal((await db.stored('gest-business-settings')).document, '00.000.000/0001-00');

  await settings(page, 'Plano');
  await page.getByLabel('Pro, plano atual').getByRole('button', { name: 'Ver planos e upgrade' }).click();
  const current = page.locator('.v2-store-plan.current');
  await current.waitFor();
  assert.equal(await current.count(), 1);
  assert.match(await current.innerText(), /Pro/);
  assert.equal(await current.getByRole('button', { name: 'Plano atual' }).isDisabled(), true);
  // Nenhum botão da Loja pode ficar sem resultado.
  assert.match(await page.getByRole('link', { name: 'Falar sobre o Plus' }).getAttribute('href'), /^mailto:/);
  assert.equal(await page.locator('.v2-store-plan a.v2-store-cta').count(), 3);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Integrações e Aparência: só há conexões que funcionam, a venda integrada fica salva e o tema permanece', async () => {
  const page = await screens.signIn('owner');
  await settings(page, 'Integrações');
  await page.getByRole('button', { name: /^Vendas integradas/ }).click();
  await page.getByText('1 conexão ativa').waitFor();
  await page.getByRole('button', { name: 'Salvar integrações' }).click();
  await page.getByText('Integrações atualizadas.').waitFor();
  // A sincronização com calendário externo não existe; a chave não pode prometer isso.
  assert.equal(await page.getByRole('button', { name: /^Agenda externa/ }).count(), 0);
  assert.deepEqual(await db.stored('state:Configurações:integrations'), { sales: true, calendar: false });
  await settings(page, 'Aparência');
  await page.locator('.gest-theme-setting').click();
  await page.locator('main.gest-v2.dark').waitFor();
  await page.getByRole('button', { name: 'Usar cor Violeta' }).click();
  await page.reload();
  await page.locator('main.gest-v2.dark').waitFor();
  await settings(page, 'Aparência');
  assert.match(await page.getByRole('button', { name: 'Usar cor Violeta' }).getAttribute('class'), /selected/);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Conta: resumo semanal liga e desliga, e desconectar encerra o acesso do outro aparelho', async () => {
  const [page, other] = await Promise.all([screens.signIn('owner'), screens.signIn('owner')]);
  await settings(page, 'Conta');
  const weekly = page.getByRole('switch', { name: /Resumo por e-mail/ });
  await page.waitForFunction(() => !document.querySelector('.settings-toggle[role=switch]').disabled);
  const before = await weekly.getAttribute('aria-checked');
  await weekly.click();
  await page.getByText(/Resumo semanal (ativado|desativado)\./).waitFor();
  assert.notEqual(await weekly.getAttribute('aria-checked'), before);
  await page.reload();
  await settings(page, 'Conta');
  await page.waitForFunction(value => document.querySelector('.settings-toggle[role=switch]').getAttribute('aria-checked') === value, before === 'true' ? 'false' : 'true');

  await page.getByRole('button', { name: 'Gerenciar sessões' }).click();
  await page.getByRole('button', { name: 'Desconectar as outras sessões' }).click();
  await page.getByRole('group', { name: 'Manter somente esta sessão?' }).getByRole('button', { name: 'Confirmar' }).click();
  await page.getByText(/Acesso encerrado\./).waitFor();
  const [{ total }] = await db.admin('select count(*)::int as total from auth.sessions where user_id=$1', [db.users.owner]);
  assert.equal(total, 1);
  await other.reload();
  await other.waitForURL('**/entrar**');
  assert.equal(await page.getByRole('button', { name: 'Configurações', exact: true }).first().isVisible(), true);
  await Promise.all([page, other].map(item => item.context().close()));
});

test('Recepcionista só vê Aparência e Conta, e não vê o resumo semanal da direção', async () => {
  const page = await screens.signIn('reception');
  await settings(page);
  const tabs = page.locator('.settings-modern-tabs button');
  await page.locator('.settings-modern-tabs').getByRole('button', { name: 'Conta', exact: true }).waitFor();
  assert.deepEqual((await tabs.allInnerTexts()).map(text => text.trim()).filter(Boolean), ['Aparência', 'Conta']);
  assert.equal(await page.getByText('Resumo por e-mail').count(), 0);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});
