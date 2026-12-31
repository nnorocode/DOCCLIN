import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaConflict } from '../lib/agenda-conflicts.ts';

const event = { id: 1, client: 'Paciente A', responsible: 'Dra. Teste', date: '2099-01-05', startMinutes: 540, durationSlots: 4, status: 'confirmed', repeat: 'Não se repete' };
const draft = { ...event, id: undefined, client: 'Paciente B', status: 'pending' };
const hit = (change = {}, existing = {}, ignore) => agendaConflict([{ ...event, ...existing }], { ...draft, ...change }, ignore)?.date;

test('mesmo dentista: sobreposição parcial, contida e idêntica avisam; horários encostados não', () => {
  assert.equal(hit(), '2099-01-05');
  assert.equal(hit({ startMinutes: 585 }), '2099-01-05');
  assert.equal(hit({ startMinutes: 555, durationSlots: 1 }), '2099-01-05');
  assert.equal(hit({ startMinutes: 600 }), undefined);
  assert.equal(hit({ startMinutes: 480 }), undefined);
});
test('outro dentista, sem responsável, outro dia, cancelados, faltas e o próprio evento não avisam', () => {
  assert.equal(hit({ responsible: 'Dr. Outro' }), undefined);
  for (const responsible of ['', '  ', 'Sem responsável']) assert.equal(hit({ responsible }, { responsible }), undefined);
  assert.equal(hit({ date: '2099-01-06' }), undefined);
  assert.equal(hit({ status: 'canceled' }), undefined);
  assert.equal(hit({}, { status: 'canceled' }), undefined);
  assert.equal(hit({}, { attendanceOutcome: 'missed' }), undefined);
  assert.equal(hit({}, {}, 1), undefined);
  assert.equal(hit({ responsible: ' dra. teste ' }), '2099-01-05');
});
test('repetições: encontra o conflito na data em que ele acontece', () => {
  assert.equal(hit({ date: '2099-01-19' }, { repeat: 'Semanalmente' }), '2099-01-19');
  assert.equal(hit({ date: '2098-12-29', repeat: 'Semanalmente' }), '2099-01-05');
  assert.equal(hit({ date: '2099-01-20' }, { repeat: 'Semanalmente' }), undefined);
});
test('evento da DOC IA e formulário manual: acento e espaços não escondem o conflito', () => {
  const reception = { responsible: 'Dra. Lívia', startMinutes: 540, durationSlots: 2, eventType: 'consulta', service: 'Consulta' };
  for (const responsible of ['Dra. Livia', 'DRA.  LÍVIA ', 'Dra. Li\u0301via']) assert.equal(hit({ responsible, durationSlots: 2 }, reception), '2099-01-05', responsible);
  assert.equal(hit({ responsible: 'Dra. Lúcia', durationSlots: 2 }, reception), undefined);
  assert.equal(hit({ responsible: 'Sem responsavel' }, { responsible: 'Sem responsável' }), undefined);
});
