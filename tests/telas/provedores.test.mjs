import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';

let screens, db;
before(async () => { screens = await startScreens({ port: 3956 }); db = screens.backend; });
after(() => screens?.close());
const choose = (page, name) => page.getByRole('button', { name: new RegExp(`Continuar com ${name}`) }).click();
const home = async page => { await page.waitForURL('**/inicio'); await page.getByRole('button', { name: 'Início', exact: true }).first().waitFor(); };

test('provedor desligado avisa sem sair do sistema; cancelado volta ao login e permite entrar com senha', async () => {
  const page = await screens.visit();
  await choose(page, 'Apple');
  await page.getByText('O acesso com Apple ainda está indisponível. Use e-mail e senha.').waitFor();
  assert.equal(new URL(page.url()).pathname, '/entrar');
  db.providers.google = null;
  await choose(page, 'Google');
  await page.getByText('O acesso com Google não foi concluído. Tente novamente ou use e-mail e senha.').waitFor();
  await page.locator('input[type=email]').fill(db.emails.owner);
  await page.locator('input[type=password]').fill('senha-ficticia');
  await page.getByRole('button', { name: /^Entrar/ }).click();
  await home(page);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('quem já tem conta entra pelos três provedores na mesma clínica, com as mesmas permissões', async () => {
  const before = (await db.admin('select count(*)::int as total from public.businesses'))[0].total;
  for (const [name, id] of [['Google', 'google'], ['Microsoft', 'azure'], ['Apple', 'apple']]) {
    db.providers[id] = { email: db.emails.reception, name: 'Recepção' };
    const page = await screens.visit();
    await choose(page, name);
    await home(page);
    assert.equal(await page.getByRole('button', { name: 'Prontuário', exact: true }).count(), 0);
    assert.deepEqual(page.problems, []);
    await page.context().close();
  }
  assert.equal((await db.admin('select count(*)::int as total from public.businesses'))[0].total, before);
});

test('conta nova pelo provedor: pede só os dados da clínica, aguarda aprovação e não repete o cadastro', async () => {
  const email = 'nova.google@example.invalid';
  db.providers.google = { email, name: 'Pessoa Google' };
  const page = await screens.visit();
  await choose(page, 'Google');
  await page.waitForURL('**/cadastro');
  await page.getByText(`Você entrou como ${email}.`).waitFor();
  await page.reload();
  await page.getByText(`Você entrou como ${email}.`).waitFor();
  const form = page.locator('.access-lab-clinic-form');
  assert.equal(await form.locator('input[name=name]').inputValue(), 'Pessoa Google');
  await form.locator('input[name=phone]').fill('(92) 90000-0000');
  await form.locator('input[name=company]').fill('Clínica Google');
  await page.getByRole('button', { name: /Concluir cadastro/ }).click();
  assert.equal(await page.getByRole('button', { name: 'Fazer depois' }).count(), 0, 'exige aceitar os termos');
  await form.locator('input[name=terms]').check();
  await page.getByRole('button', { name: /Concluir cadastro/ }).click();
  await page.getByRole('button', { name: 'Fazer depois' }).click();
  await page.getByText(/A clínica aguarda aprovação da equipe DOCCLIN/).waitFor();
  const again = await screens.visit();
  await choose(again, 'Google');
  await again.getByText(/A clínica aguarda aprovação da equipe DOCCLIN/).waitFor();
  const rows = await db.admin('select b.name,b.status,m.role,m.display_name,m.phone from public.business_members m join public.businesses b on b.id=m.business_id where m.email=$1', [email]);
  assert.deepEqual(rows, [{ name: 'Clínica Google', status: 'pending', role: 'owner', display_name: 'Pessoa Google', phone: '(92) 90000-0000' }]);
  assert.deepEqual([...page.problems, ...again.problems], []);
  for (const item of [page, again]) await item.context().close();
});

test('convite para a equipe aceito com Google: sem criar senha e só depois do aceite', async () => {
  const to = 'equipe.google@example.invalid', owner = await screens.signIn('owner');
  await owner.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await owner.getByRole('button', { name: 'Usuários e acessos' }).click();
  const form = owner.locator('.access-invite form');
  await form.getByLabel('Nome').fill('Pessoa Equipe');
  await form.getByLabel('E-mail').fill(to);
  await form.getByRole('button', { name: /adicionar|convi|enviar/i }).click();
  await owner.getByText(/Link enviado/).waitFor();
  db.providers.google = { email: to, name: 'Pessoa Equipe' };
  const page = await screens.visit();
  await choose(page, 'Google');
  await page.getByRole('heading', { name: 'Convite para a equipe' }).waitFor();
  const members = () => db.admin('select role,active from public.business_members where email=$1', [to]);
  assert.deepEqual(await members(), []);
  await page.locator('input[name=terms]').check();
  await page.getByRole('button', { name: 'Aceitar convite e entrar' }).click();
  await home(page);
  assert.deepEqual(await members(), [{ role: 'reception', active: true }]);
  for (const item of [owner, page]) { assert.deepEqual(item.problems, []); await item.context().close(); }
});

test('convite Pro aceito com Google: 2 meses liberados para o e-mail convidado e recusado para outro', async () => {
  const to = 'piloto.google@example.invalid';
  const id = await db.functions.service('request_pilot', { person: 'Pessoa Piloto', email: to, phone: '92999990000', clinic: 'Clínica Piloto Google', city: 'Manaus', region: 'AM' });
  await db.functions.pilot(new Request('https://interno.invalid', { method: 'POST', headers: { authorization: `Bearer ${db.functions.env.SUPABASE_SERVICE_ROLE_KEY}` }, body: JSON.stringify({ request_id: id }) }));
  const link = db.sent.filter(mail => mail.type === 'pilot').at(-1).html.match(/href="([^"]*convite=[^"]*)"/)[1];
  const open = async (email, clinic) => {
    db.providers.google = { email, name: 'Pessoa Piloto' };
    const page = await screens.visit(link);
    await choose(page, 'Google');
    const form = page.locator('.access-lab-clinic-form');
    await form.locator('input[name=phone]').fill('(92) 90000-0000');
    await form.locator('input[name=company]').fill(clinic);
    await form.locator('input[name=terms]').check();
    await page.getByRole('button', { name: /Concluir cadastro/ }).click();
    await page.getByRole('button', { name: 'Fazer depois' }).click();
    return page;
  };
  const other = await open('outra.google@example.invalid', 'Clínica Outra');
  await other.getByText(/Este convite expirou, já foi usado ou foi enviado para outro e-mail/).waitFor();
  const page = await open(to, 'Clínica Piloto Google');
  await home(page);
  const [clinic] = await db.admin("select status,plan,trial_ends_at>now()+interval '58 days' as trial from public.businesses where name='Clínica Piloto Google'");
  assert.deepEqual(clinic, { status: 'approved', plan: 'pro', trial: true });
  for (const item of [other, page]) { assert.deepEqual(item.problems, []); await item.context().close(); }
});
