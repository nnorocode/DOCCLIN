import test from 'node:test';
import assert from 'node:assert/strict';
import { fullDatabaseFixture, clinicalRecord } from './full-database-fixture.mjs';

const f = await fullDatabaseFixture();
const root = () => f.db.exec('reset role');
const erase = id => f.one('select public.erase_patient($1,$2) as r', [f.business, id]).then(row => row.r);
const patient = (id, name, phone = '') => ({ id, name, phone, status: 'Ativo' });

test('Diretor exclui paciente sem atendimento, inclusive das versões antigas e das conversas', async () => {
  await f.asUser(f.users.owner);
  await f.write('gest-clients', [patient('paciente-errado', 'Cadastro Errado', '(92) 99999-1234'), patient('paciente-certo', 'Outra Pessoa', '(92) 98888-0000')]);
  await f.write('gest-clients', [patient('paciente-errado', 'Cadastro Errado', '(92) 99999-1234'), { ...patient('paciente-certo', 'Outra Pessoa', '(92) 98888-0000'), status: 'Inativo' }]);
  await f.one('select public.save_clinical_record($1,$2,$3,0)', [f.business, 'paciente-errado', clinicalRecord('paciente-errado', 'Cadastro Errado')]);
  await root();
  for (const recipient of ['559299991234', '5592988880000'])
    await f.db.query("insert into public.clinic_whatsapp_messages(business_id,phone_id,recipient,direction,body,status) values($1,'12345',$2,'inbound','oi','received')", [f.business, recipient]);
  await f.asUser(f.users.owner);
  assert.deepEqual(await erase('paciente-errado'), { erased: true });
  assert.deepEqual((await f.stored('gest-clients')).map(row => row.id), ['paciente-certo']);
  await root();
  const { rows } = await f.db.query("select value from public.business_state_history where business_id=$1 and state_key='gest-clients'", [f.business]);
  assert.ok(rows.length >= 3);
  assert.ok(rows.every(row => !row.value.includes('Cadastro Errado') && row.value.includes('Outra Pessoa')));
  assert.deepEqual((await f.db.query('select recipient from public.clinic_whatsapp_messages where business_id=$1', [f.business])).rows, [{ recipient: '5592988880000' }]);
  assert.equal((await f.one("select count(*)::int n from public.clinical_records where patient_id='paciente-errado'")).n, 0);
});
test('Paciente com agenda ou prontuário preenchido não é apagado', async () => {
  await f.asUser(f.users.owner);
  await f.write('gest-clients', [patient('com-agenda-1', 'Com Agenda'), patient('com-ficha-01', 'Com Ficha')]);
  await f.write('gest-agenda-events', [{ id: 'e1', client: 'Com Agenda', date: '2026-12-30' }]);
  await f.one('select public.save_clinical_record($1,$2,$3,0)', [f.business, 'com-ficha-01', { ...clinicalRecord('com-ficha-01', 'Com Ficha'), anamnesis: 'Alergia' }]);
  assert.deepEqual(await erase('com-agenda-1'), { erased: false, ties: ['agenda'] });
  assert.deepEqual(await erase('com-ficha-01'), { erased: false, ties: ['Prontuário'] });
  assert.equal((await f.stored('gest-clients')).length, 2);
});
test('Só a gestão da própria clínica exclui paciente', async () => {
  for (const id of [f.users.dentist, f.users.reception, f.other.owner]) {
    await f.asUser(id);
    await assert.rejects(erase('com-ficha-01'), /Acesso negado/);
  }
});
test('Aceite dos termos fica registrado uma vez por versão, com data do servidor', async () => {
  await f.asUser(f.users.owner);
  for (let i = 0; i < 2; i++) await f.one("select public.accept_terms('2026-12-31')");
  await assert.rejects(f.one("select public.accept_terms('2020-01-01')"), /Versão inválida/);
  await assert.rejects(f.one('select * from private.terms_acceptance'), /permission denied/);
  await root();
  assert.equal((await f.one('select count(*)::int n from private.terms_acceptance')).n, 1);
});
test('Link do e-mail desliga só o resumo de quem recebeu', async () => {
  for (const id of [f.users.owner, f.users.admin]) {
    await root();
    await f.db.query("insert into private.account_options(business_id,user_id,weekly,zone) values($1,$2,true,'America/Manaus')", [f.business, id]);
  }
  const { code } = await f.one('select public.weekly_cancel_code($1,$2) as code', [f.business, f.users.owner]);
  await f.db.exec('set role anon');
  await assert.rejects(f.one('select public.weekly_cancel_code($1,$2)', [f.business, f.users.owner]), /permission denied/);
  assert.equal((await f.one('select public.cancel_weekly_digest(gen_random_uuid()) as ok')).ok, false);
  assert.equal((await f.one('select public.cancel_weekly_digest($1) as ok', [code])).ok, true);
  await root();
  const { rows } = await f.db.query('select user_id from private.account_options where weekly');
  assert.deepEqual(rows, [{ user_id: f.users.admin }]);
});
test('Pedido de encerramento é só do Diretor e tem limite diário', async () => {
  const open = (person, kind) => f.one('select public.open_privacy_request($1,$2,$3,$4) as r', [person, f.business, kind, ' detalhe ']);
  await f.asUser(f.users.owner);
  await assert.rejects(open(f.users.owner, 'closure'), /permission denied/);
  await root();
  await assert.rejects(open(f.users.admin, 'closure'), /Acesso negado/);
  await assert.rejects(open(f.other.owner, 'other'), /Acesso negado/);
  assert.match((await open(f.users.reception, 'other')).r.protocol, /^[0-9a-f-]{36}$/);
  for (let i = 0; i < 5; i++) await open(f.users.owner, 'closure');
  await assert.rejects(open(f.users.owner, 'closure'), /Limite de pedidos/);
});
test('Conta de equipe encerrada perde nome, e-mail e acesso; Diretor é recusado', async () => {
  await root();
  await assert.rejects(f.one('select public.close_account($1)', [f.users.owner]), /Conta de Diretor/);
  for (let i = 0; i < 2; i++) await f.one('select public.close_account($1)', [f.users.dentist]);
  await f.db.query("update auth.users set email='embaralhado' where id=$1", [f.users.dentist]);
  assert.deepEqual(await f.one('select display_name,email,active from public.business_members where user_id=$1', [f.users.dentist]), { display_name: 'Conta excluída', email: '', active: false });
  await f.asUser(f.users.dentist);
  assert.equal(await f.visible('gest-clients'), null);
  await assert.rejects(f.one('select public.close_account($1)', [f.users.dentist]), /permission denied/);
});
