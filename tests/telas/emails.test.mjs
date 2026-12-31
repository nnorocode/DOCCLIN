import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';

const secret = 'Senha-Nova-2026!';
let screens, db;
before(async () => { screens = await startScreens({ port: 3955 }); db = screens.backend; });
after(() => screens?.close());

const latest = (type, to) => db.sent.filter(mail => mail.type === type && mail.to === to).at(-1);
const users = async owner => {
  await owner.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await owner.getByRole('button', { name: 'Usuários e acessos' }).click();
  return owner.locator('.access-settings');
};
const invite = async (panel, name, email) => {
  const form = panel.locator('.access-invite form');
  await form.getByLabel('Nome').fill(name);
  await form.getByLabel('E-mail').fill(email);
  await form.getByRole('button', { name: /adicionar|convi|enviar/i }).click();
};
const createPassword = async (page, button) => {
  await page.locator('#access-lab-new-password').fill(secret);
  await page.locator('#access-lab-confirm').fill(secret);
  const terms = page.locator('input[name=terms]');
  if (await terms.count()) await terms.check();
  await page.getByRole('button', { name: button }).click();
};

const fillSignup = async (page, to, clinic) => {
  await page.locator('input[name=name]').fill('Pessoa Cadastro');
  await page.locator('input[name=email]').first().fill(to);
  await page.locator('input[name=phone]').fill('(92) 90000-0000');
  await page.locator('#access-lab-signup-password').fill(secret);
  await page.locator('#access-lab-signup-confirm').fill(secret);
  await page.locator('input[name=terms]').check();
  await page.locator('form button[type=submit]').first().click();
  await page.locator('input[name=company]').fill(clinic);
  await page.getByRole('button', { name: /Concluir cadastro/ }).click();
  await page.getByRole('button', { name: 'Fazer depois' }).click();
  await page.getByText('Confira seu e-mail para confirmar o cadastro antes de entrar.').waitFor();
};
const login = async (page, to) => {
  await page.locator('input[type=email]').fill(to);
  await page.locator('input[type=password]').fill(secret);
  await page.getByRole('button', { name: /^Entrar/ }).click();
};

test('convite: e-mail em português, senha criada pelo link, acesso à clínica e link de uso único', async () => {
  const owner = await screens.signIn('owner');
  const panel = await users(owner), to = 'nova@example.invalid';
  await invite(panel, 'Pessoa Nova', to);
  await panel.getByText(/Link enviado/).waitFor();
  const mail = latest('invite', to);
  assert.match(mail.html, /Você recebeu um convite.*DOCCLIN/s);
  assert.equal((await db.admin('select id from public.business_members where email=$1', [to])).length, 0, 'sem acesso antes do aceite');

  const guest = await screens.visit(mail.link);
  await guest.getByRole('heading', { name: 'Crie sua senha' }).waitFor();
  await guest.getByText(/convite para fazer parte da equipe de .* como Recepcionista/).waitFor();
  await createPassword(guest, 'Aceitar convite e entrar');
  await guest.waitForURL('**/inicio');
  await guest.getByRole('button', { name: 'Início', exact: true }).first().waitFor();
  const [member] = await db.admin('select id,role,active from public.business_members where email=$1', [to]);
  assert.deepEqual([member.role, member.active], ['reception', true]);
  assert.equal((await db.admin("select module from public.module_permissions where member_id=$1 and module='clinical' and allowed", [member.id])).length, 0, 'recepção sem prontuário');

  const again = await screens.visit(mail.link);
  await again.getByText('O link expirou ou já foi usado.').waitFor();
  // A senha criada pelo link funciona no próximo login.
  await (await screens.signIn(to, secret)).context().close();
  await again.context().close();

  await invite(panel, 'Pessoa Nova', to);
  await panel.getByText(/já tem acesso|Já existe uma conta/).waitFor();
  assert.equal(db.sent.filter(item => item.to === to).length, 1);

  // Depois de removida, a pessoa recebe outro e-mail e entra com a senha que já tinha.
  await owner.reload();
  await users(owner);
  await panel.getByRole('button', { name: /@example/ }).first().click();
  // A tela é ampliada em 120%: a lista precisa abrir junto do campo, e não fora da janela.
  const [field, list] = await Promise.all([panel.locator('[aria-expanded=true]'), owner.getByRole('listbox')].map(item => item.boundingBox()));
  assert.ok(Math.abs(field.x - list.x) < 10 && Math.abs(field.width - list.width) < 20 && list.y - field.y - field.height < 20, `lista longe do campo: ${JSON.stringify([field, list])}`);
  await owner.getByRole('option', { name: new RegExp(to) }).click();
  await panel.getByRole('button', { name: 'Remover acesso' }).first().click();
  await owner.locator('dialog[open]').getByRole('button', { name: 'Remover acesso' }).click();
  await panel.getByText('Acesso removido.').waitFor();
  await invite(panel, 'Pessoa Nova', to);
  await panel.getByText(/Link enviado/).waitFor();
  const back = latest('magiclink', to);
  assert.match(back.html, /Seu convite continua disponível/);
  const returning = await screens.visit(back.link);
  await returning.getByRole('heading', { name: 'Convite para a equipe' }).waitFor();
  await returning.locator('input[name=terms]').check();
  await returning.getByRole('button', { name: 'Aceitar convite e entrar' }).click();
  await returning.waitForURL('**/inicio');
  assert.equal((await db.admin('select active from public.business_members where id=$1', [member.id]))[0].active, true);
  assert.deepEqual([...owner.problems, ...guest.problems, ...returning.problems], []);
  for (const page of [owner, guest, returning]) await page.context().close();
});

test('cadastro: sem confirmar não entra; confirmado, aguarda a aprovação da clínica', async () => {
  const to = 'cadastro@example.invalid', page = await screens.visit('/cadastro');
  await fillSignup(page, to, 'Clínica Cadastro');
  const mail = latest('signup', to);
  assert.match(mail.html, /Confirmar cadastro/);

  const early = await screens.visit();
  await login(early, to);
  await early.getByText('Confirme seu e-mail antes de entrar.').waitFor();
  const confirmed = await screens.visit(mail.link);
  await login(confirmed, to);
  await confirmed.getByText(/A clínica aguarda aprovação da equipe DOCCLIN/).waitFor();
  assert.equal((await db.admin("select status from public.businesses where name='Clínica Cadastro'"))[0].status, 'pending');
  for (const item of [page, early, confirmed]) await item.context().close();
});

test('esqueci a senha: não revela quem tem conta, troca a senha e a antiga para de valer', async () => {
  const ask = async email => {
    const page = await screens.visit('/recuperar-senha');
    await page.locator('input[type=email]').fill(email);
    await page.getByRole('button', { name: /Solicitar link/ }).click();
    await page.getByText('Se houver uma conta para o e-mail informado').waitFor();
    await page.context().close();
  };
  const before = db.sent.length;
  await ask('ninguem@example.invalid');
  assert.equal(db.sent.length, before);
  await ask(db.emails.dentist);
  const mail = latest('recovery', db.emails.dentist);
  assert.match(mail.html, /Redefinir senha/);
  const page = await screens.visit(mail.link);
  await page.getByRole('heading', { name: 'Crie uma nova senha' }).waitFor();
  await createPassword(page, 'Redefinir senha');
  await page.getByText('Você já pode entrar com a nova senha.').waitFor();
  const old = await screens.visit();
  await old.locator('input[type=email]').fill(db.emails.dentist);
  await old.locator('input[type=password]').fill('senha-ficticia');
  await old.getByRole('button', { name: /^Entrar/ }).click();
  await old.getByText('E-mail ou senha incorretos.').waitFor();
  await (await screens.signIn('dentist', secret)).context().close();
  for (const item of [page, old]) await item.context().close();
});

test('troca de e-mail: pede confirmação nos dois endereços e só então muda', async () => {
  const page = await screens.signIn('admin'), to = 'admin.novo@example.invalid';
  await page.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await page.getByRole('button', { name: 'Conta', exact: true }).click();
  await page.getByRole('button', { name: /Editar/ }).first().click();
  await page.locator('.settings-profile-card input[type=email]').fill(to);
  await page.locator('.settings-profile-card').getByRole('button', { name: /Salvar/ }).click();
  await page.getByText('Confirme a troca de e-mail nos links recebidos.').waitFor();
  const current = async () => (await db.admin('select u.email,m.email as member from auth.users u join public.business_members m on m.user_id=u.id where u.id=$1', [db.users.admin]))[0];
  const visits = [await screens.visit(latest('email_change', db.emails.admin).link)];
  assert.equal((await current()).email, db.emails.admin);
  visits.push(await screens.visit(latest('email_change', to).link));
  assert.deepEqual(await current(), { email: to, member: to });
  for (const item of [page, ...visits]) await item.context().close();
  await (await screens.signIn(to)).context().close();
});

test('convite Pro: do pedido até a clínica ativa por 2 meses, mesmo entrando sem o link', async () => {
  const ask = email => db.functions.service('request_pilot', { person: 'Pessoa Piloto', email, phone: '92999990000', clinic: 'Clínica Piloto', city: 'Manaus', region: 'AM' });
  const send = (request_id, key = db.functions.env.SUPABASE_SERVICE_ROLE_KEY) => db.functions.pilot(new Request('https://interno.invalid', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ request_id }) }));
  const to = 'piloto@example.invalid', id = await ask(to);
  assert.equal((await send(id, 'outra')).status, 403);
  assert.equal((await send(id)).status, 200);
  const old = latest('pilot', to);
  assert.match(old.html, /Pessoa, seu acesso ao DOCCLIN Pro está liberado.*2 meses, sem custo/s);
  assert.equal((await send(id)).status, 200);
  const mail = latest('pilot', to), link = mail.html.match(/href="([^"]*convite=[^"]*)"/)[1];
  assert.ok(!old.html.includes(link), 'o segundo envio troca o link');

  const signup = await screens.visit(link);
  await signup.getByText('Convite do plano Pro por 2 meses.').waitFor();
  await fillSignup(signup, to, 'Clínica Piloto');
  // Entra pelo link de confirmação, sem o código do convite no endereço.
  const page = await screens.visit(latest('signup', to).link);
  await login(page, to);
  await page.waitForURL('**/inicio');
  await page.getByRole('button', { name: 'Início', exact: true }).first().waitFor();
  const [clinic] = await db.admin("select status,plan,details->>'city' as city,round(extract(epoch from trial_ends_at-now())/86400)::int as days from public.businesses where name='Clínica Piloto'");
  assert.deepEqual([clinic.status, clinic.plan, clinic.city], ['approved', 'pro', 'Manaus']);
  assert.ok(clinic.days >= 59 && clinic.days <= 62);
  assert.equal((await send(id)).status, 409, 'convite usado não é reenviado');

  // Convite de outra pessoa não libera o plano.
  const other = 'intruso@example.invalid', second = await ask('convidado@example.invalid');
  await send(second);
  const stolen = latest('pilot', 'convidado@example.invalid').html.match(/href="([^"]*convite=[^"]*)"/)[1];
  const intruder = await screens.visit(stolen);
  await fillSignup(intruder, other, 'Clínica Intrusa');
  const entry = await screens.visit(latest('signup', other).link);
  await login(entry, other);
  await entry.getByText(/A clínica aguarda aprovação da equipe DOCCLIN/).waitFor();
  assert.deepEqual([...signup.problems, ...page.problems], []);
  for (const item of [signup, page, intruder, entry]) await item.context().close();
});

test('resumo semanal: só gestores inscritos, valores do banco, uma vez por semana e nova tentativa após falha', async () => {
  const monday = '2027-01-04T12:00:00Z';
  for (const id of ['owner', 'admin', 'dentist'].map(role => db.users[role])) await db.admin("insert into private.account_options(business_id,user_id,weekly,zone) values($1,$2,true,'America/Manaus') on conflict(business_id,user_id) do update set weekly=true,zone='America/Manaus'", [db.business, id]);
  // O banco local não muda de data. Só o relógio das funções é fixado em uma segunda-feira, às 8h.
  for (const name of ['claim_weekly_digest', 'weekly_payload']) {
    const [{ sql }] = await db.admin('select pg_get_functiondef(oid) as sql from pg_proc where proname=$1', [name]);
    await db.admin(sql.replaceAll('weekly_eligible(now())', `weekly_eligible('${monday}'::timestamptz)`));
  }
  await db.seed({
    'gest-clients': [{ id: 'p1', name: 'Pessoa Alfa', createdAt: '2026-12-30T12:00:00Z' }],
    'gest-agenda-events': [
      { id: 1, date: '2027-01-05', status: 'confirmed' }, { id: 2, date: '2027-01-06', status: 'canceled' },
      { id: 3, date: '2026-12-28', status: 'confirmed', repeat: 'Semanalmente' },
    ],
  });
  await db.admin("insert into vault.decrypted_secrets values('docclin_limits_worker',$1)", ['a'.repeat(64)]);
  const run = key => db.functions.digest(new Request('https://interno.invalid', { method: 'POST', headers: { authorization: `Bearer ${key}` } }));
  assert.equal((await run('b'.repeat(64))).status, 403);
  const sent = () => db.sent.filter(mail => mail.type === 'digest');
  db.functions.resendStatus = 500;
  assert.deepEqual(await (await run('a'.repeat(64))).json(), { sent: 0, claimed: 2 });
  await db.admin("update private.weekly_digest set claimed_at=now()-interval '10 minutes'");
  db.functions.resendStatus = 200;
  assert.deepEqual(await (await run('a'.repeat(64))).json(), { sent: 2, claimed: 2 });
  assert.deepEqual(await (await run('a'.repeat(64))).json(), { sent: 0, claimed: 0 });
  assert.equal(new Set(sent().map(mail => mail.key)).size, 2, 'a nova tentativa repete a chave, e o Resend não duplica');
  if (process.env.TELAS_FOTOS) for (const mail of db.sent) await (await import('node:fs/promises')).writeFile(`${process.env.TELAS_FOTOS}/${mail.type}.html`, mail.html);
  const html = sent().at(-1).html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(html, /Novos pacientes 1 /);
  assert.match(html, /2 compromissos agendados\./);
});
