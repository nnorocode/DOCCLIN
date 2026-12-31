import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { open } from './dados.mjs';

let screens, db;
before(async () => { screens = await startScreens({ port: 3957 }); db = screens.backend; });
after(() => screens?.close());

const clinic = { latitude: -3.1, longitude: -60.02, accuracy: 10 };
const located = async (role, position = clinic) => {
  const page = await screens.signIn(role);
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(position);
  await open(page, 'Equipe', 'Ponto');
  await page.getByRole('button', { name: 'Fechar tutorial' }).click();
  return page;
};
const tab = (page, name) => page.locator('.clock-tabs').getByRole('button', { name, exact: true }).click();

test('Ponto: o Diretor define local e jornada, a recepção marca, e Colaboradores mostra a presença', async () => {
  const owner = await located('owner');
  await tab(owner, 'Configuração');
  await owner.getByRole('button', { name: 'Usar minha localização' }).click();
  await owner.getByText('Centro: -3.10000, -60.02000 · raio de 150 m').waitFor();
  // Um clique a 128 px do centro, na tela ampliada, equivale a 128/1,2 px do mapa.
  const map = owner.getByRole('button', { name: 'Clique no mapa para definir o centro do ponto' }), box = await map.boundingBox();
  await map.click({ position: { x: box.width / 2 + 60, y: box.height / 2 } });
  await owner.getByText('Centro do ponto definido no mapa.').waitFor();
  const text = await owner.getByText(/^Centro: -/).innerText(), longitude = Number(text.match(/, (-[\d.]+)/)[1]);
  const expected = 60 / 1.2 / 256 / 2 ** 16 * 360;
  assert.ok(Math.abs(longitude + 60.02 - expected) < expected * .1, `${longitude + 60.02} em vez de ${expected}`);
  await owner.getByRole('button', { name: 'Usar minha localização' }).click();
  await owner.getByText('Centro: -3.10000, -60.02000').waitFor();
  await tab(owner, 'Pessoas');
  await owner.locator('.clock-form .lab-select-trigger').click();
  await owner.getByRole('option', { name: /reception/ }).click();
  await owner.locator('input[type=time]').first().fill('00:00');
  await owner.locator('input[type=time]').last().fill('23:59');
  await owner.getByRole('button', { name: 'Salvar horário' }).click();
  await owner.getByText(/Horário de reception.* salvo\./).waitFor();

  const reception = await located('reception', { ...clinic, latitude: -3.2 });
  assert.equal(await reception.locator('.clock-tabs').getByRole('button', { name: 'Configuração' }).count(), 0);
  await tab(reception, 'Marcação de pontos');
  await reception.getByRole('button', { name: 'Registrar entrada' }).click();
  await reception.getByText(/Clique em Vincular este aparelho/).waitFor();
  await reception.getByRole('button', { name: 'Vincular este aparelho' }).click();
  await reception.getByText(/Este navegador foi vinculado/).waitFor();
  await reception.getByRole('button', { name: 'Registrar entrada' }).click();
  await reception.getByText(/Fora do raio permitido/).waitFor();
  await reception.context().setGeolocation(clinic);
  await reception.getByRole('button', { name: 'Permitir e testar localização' }).click();
  await reception.getByText('Localização dentro do raio permitido. Nenhum ponto foi registrado.').waitFor();
  assert.equal((await db.admin('select id from public.clock_events')).length, 0);
  await reception.getByRole('button', { name: 'Registrar entrada' }).click();
  await reception.getByText(/Entrada registrada às/).waitFor();
  await reception.getByRole('button', { name: 'Registrar saída' }).click();
  await reception.getByText(/Aguarde 30 segundos/).waitFor();
  await db.admin("update public.clock_events set at=at-interval '1 minute'");
  await reception.getByRole('button', { name: 'Registrar saída' }).click();
  await reception.getByText(/Saída registrada às/).waitFor();
  assert.deepEqual((await db.admin('select type from public.clock_events order by at')).map(row => row.type), ['entrada', 'saída']);

  await owner.reload();
  await open(owner, 'Equipe', 'Colaboradores');
  await owner.getByRole('button', { name: /^Presenças hoje: 1\./ }).waitFor();
  const row = owner.locator('.team-summary-table tbody tr').filter({ hasText: 'reception' });
  assert.match(await row.innerText(), /Recepcionista/);
  assert.match(await row.innerText(), /00:00–23:59/);
  for (const page of [owner, reception]) { assert.deepEqual(page.problems, []); await page.context().close(); }
});

test('sem "Registrar ponto", a pessoa consulta e o botão fica desligado, na tela e no banco', async () => {
  const [member] = await db.admin('select id from public.business_members where user_id=$1', [db.users.dentist]);
  await db.admin("insert into public.module_permissions(business_id,member_id,module,allowed) values($1,$2,'time_clock:create',false) on conflict(member_id,module) do update set allowed=false", [db.business, member.id]);
  const page = await located('dentist');
  await tab(page, 'Marcação de pontos');
  await page.getByText('Seu acesso permite só consultar o ponto.').waitFor();
  assert.ok(await page.getByRole('button', { name: /Registrar entrada/ }).isDisabled());
  await db.as(db.users.dentist, 'select public.bind_clock_device($1,$2)', [db.business, 'aparelho-ficticio-12345678901234567890']);
  await assert.rejects(db.as(db.users.dentist, 'select public.mark_clock($1,gen_random_uuid(),$2,$3,$4,10)', [db.business, 'aparelho-ficticio-12345678901234567890', clinic.latitude, clinic.longitude]), /não permite/);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});
