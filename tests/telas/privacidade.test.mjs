import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { open } from './dados.mjs';
import { startScreens } from './ambiente.mjs';

let screens, db;
before(async () => { screens = await startScreens({ port: 3959 }); db = screens.backend; });
after(() => screens?.close());
const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** Critérios A e AA da WCAG 2.1 que uma ferramenta consegue conferir. Não substitui teste com pessoas. */
const problems = async (page, scope = 'body') => {
  await page.evaluate(axe);
  return page.evaluate(async scope => (await window.axe.run(scope, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations
    .map(item => `${item.id}: ${item.nodes.slice(0, 6).map(node => `${node.target.join(' ')} [${node.any[0]?.message ?? node.failureSummary}]`).join(' | ')}`), scope);
};
const settings = async page => {
  await page.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await page.getByRole('button', { name: 'Conta', exact: true }).first().click();
  return page.locator('.account-privacy');
};

for (const path of ['/', '/privacidade', '/termos', '/cookies', '/meus-dados', '/cancelar-resumo', '/entrar', '/cadastro', '/recuperar-senha']) {
  test(`página ${path} passa na verificação automática de acessibilidade`, async () => {
    const page = await screens.visit(path);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await problems(page), []);
    assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}
test('links legais existem e o aviso de armazenamento não volta depois de lido', async () => {
  const page = await screens.visit('/');
  await page.getByRole('button', { name: 'Entendi' }).click();
  for (const href of await page.locator('.n-footer a[href^="/"]').evaluateAll(links => links.map(link => link.getAttribute('href')))) {
    assert.equal((await fetch(new URL(href, screens.base))).status, 200, href);
  }
  assert.equal(await page.locator('a[href="#"]').count(), 0);
  await page.goto(`${screens.base}/cadastro`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.storage-notice').count(), 0);
  assert.deepEqual(await page.locator('.access-lab-terms a').evaluateAll(links => links.map(link => link.getAttribute('href'))), ['/termos', '/privacidade']);
});
test('teclado: atalho leva ao conteúdo e o foco fica visível', async () => {
  const page = await screens.visit('/');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Ir para o conteúdo');
  await page.keyboard.press('Tab');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
});
test('resumo semanal: cancelar pelo link do e-mail pede um clique e vale só para o código certo', async () => {
  await db.admin("insert into private.account_options(business_id,user_id,weekly,zone) values($1,$2,true,'America/Manaus') on conflict(business_id,user_id) do update set weekly=true", [db.business, db.users.owner]);
  const [{ cancel_code: code }] = await db.admin('select cancel_code from private.account_options where user_id=$1', [db.users.owner]);
  const on = async () => (await db.admin('select weekly from private.account_options where user_id=$1', [db.users.owner]))[0].weekly;
  const page = await screens.visit(`/cancelar-resumo?codigo=${code}`);
  assert.equal(await on(), true, 'abrir o link não cancela');
  await page.getByRole('button', { name: 'Cancelar o resumo' }).click();
  await page.getByText(/Você não vai mais receber/).waitFor();
  assert.equal(await on(), false);
  const wrong = await screens.visit(`/cancelar-resumo?codigo=${crypto.randomUUID()}`);
  await wrong.getByRole('button', { name: 'Cancelar o resumo' }).click();
  await wrong.getByText(/Este link não é válido/).waitFor();
  await db.admin('update private.account_options set weekly=true');
  await db.functions.digest(new Request(`https://interno.invalid/?cancelar=${code}`));
  assert.equal(await on(), true, 'GET não cancela');
  assert.equal((await db.functions.digest(new Request(`https://interno.invalid/?cancelar=${code}`, { method: 'POST' }))).status, 200);
  assert.equal(await on(), false);
});
test('Diretor pede o encerramento, recebe protocolo e a equipe é avisada', async () => {
  const page = await screens.signIn('owner'), card = await settings(page);
  assert.equal(await card.getByRole('button', { name: 'Excluir minha conta' }).count(), 0);
  await card.getByRole('button', { name: 'Encerrar a clínica' }).click();
  await card.getByRole('textbox').fill('Fecharemos em <b>março</b>');
  await card.getByRole('button', { name: 'Enviar pedido' }).click();
  await card.getByText(/Pedido enviado. Protocolo [0-9A-F]{8}/).waitFor();
  const [team, person] = db.sent.filter(mail => mail.type === 'privacy');
  assert.equal(team.to, 'contact@nnorocode.com');
  assert.equal(team.replyTo, db.emails.owner);
  assert.match(team.html, /&lt;b&gt;março/);
  assert.equal(person.to, db.emails.owner);
  assert.equal((await db.admin("select status from public.businesses where id=$1", [db.business]))[0].status, 'approved', 'nada muda sem a equipe');
  assert.deepEqual(await problems(page, '.account-privacy'), []);
});
test('menor de idade exige responsável; paciente sem registros é excluído, com registros não', async () => {
  const page = await screens.signIn('owner');
  await open(page, 'Atendimento', 'Pacientes');
  await page.getByRole('button', { name: /cadastrar (paciente|cliente)/i }).first().click();
  const form = page.locator('form.v2-client-form');
  await form.getByLabel(/Nome ou razão social/).fill('Criança Exemplo');
  await form.getByLabel(/CPF\/CNPJ/).fill('000.000.000-00');
  assert.equal(await form.getByLabel(/Responsável legal/).count(), 0);
  await form.getByLabel('Data de nascimento').fill(`${new Date().getFullYear() - 8}-05-10`);
  await form.getByRole('button', { name: 'Salvar paciente' }).click();
  assert.equal(await form.count(), 1, 'não salva sem responsável');
  await form.getByLabel(/Responsável legal/).fill('Mãe Exemplo');
  await form.getByLabel(/O responsável autorizou/).check();
  await form.getByRole('button', { name: 'Salvar paciente' }).click();
  await page.getByText('Criança Exemplo').first().waitFor();
  const saved = async () => (await db.stored('gest-clients') ?? []).filter(row => row.name === 'Criança Exemplo');
  for (let i = 0; i < 50 && !(await saved()).length; i++) await page.waitForTimeout(100);
  const [{ id, guardian, guardianConsent }] = await saved();
  assert.deepEqual([guardian, guardianConsent], ['Mãe Exemplo', true]);

  const erase = async () => {
    await page.getByRole('button', { name: 'Ficha', exact: true }).first().click();
    await page.getByRole('button', { name: /editar/i }).first().click();
    await page.getByRole('button', { name: 'Excluir paciente' }).click();
    await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
  };
  await db.seed({ 'gest-agenda-events': [{ id: 'evento', client: 'Criança Exemplo', patientId: id, date: '2026-12-30', start: '09:00', end: '09:30' }] });
  await erase();
  await page.getByText(/Este paciente tem registros em Agenda/).waitFor();
  assert.equal((await saved()).length, 1);
  await db.seed({ 'gest-agenda-events': [] });
  await page.getByRole('button', { name: 'Excluir paciente' }).click();
  await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
  await form.waitFor({ state: 'detached' });
  assert.equal((await saved()).length, 0);
  assert.deepEqual(page.problems, []);
});
test('pessoa da equipe exclui a própria conta e não entra mais', async () => {
  const page = await screens.signIn('reception'), card = await settings(page);
  await card.getByRole('button', { name: 'Excluir minha conta' }).click();
  const confirm = card.getByRole('button', { name: 'Excluir definitivamente' });
  assert.equal(await confirm.isDisabled(), true);
  await card.getByLabel(/Digite EXCLUIR/).fill('excluir');
  await confirm.click();
  await page.waitForURL('**/entrar');
  const [member] = await db.admin('select display_name,email,active from public.business_members where user_id=$1', [db.users.reception]);
  assert.deepEqual(member, { display_name: 'Conta excluída', email: '', active: false });
  await page.locator('input[type=email]').fill(db.emails.reception);
  await page.locator('input[type=password]').fill('senha-ficticia');
  await page.getByRole('button', { name: /^Entrar/ }).click();
  await page.getByText('E-mail ou senha incorretos.').waitFor();
});
