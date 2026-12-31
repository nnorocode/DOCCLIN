import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAppointment, patientReceived } from '../lib/patient-summary.ts';

const people = [{ id: 'a', name: 'Pessoa Um' }, { id: 'b', name: 'Pessoa Um' }, { id: 'c', name: 'Pessoa Dois' }];
const income = (customer, clinicalPatientId, amounts, extra = {}) => ({ kind: 'income', customer, clinicalPatientId, installments: amounts.map(([amountCents, status]) => ({ amountCents, status })), ...extra });

test('valor recebido segue o vínculo do paciente e não soma homônimos', () => {
  const total = patientReceived(people, [
    income('Pessoa Um', 'b', [[10000, 'paid'], [5000, 'pending']]),
    income('Pessoa Um', undefined, [[700, 'paid']]),
    income('Pessoa Dois', undefined, [[300, 'paid']]),
    income('Pessoa Dois', undefined, [[900, 'paid']], { cancelled: true }),
  ]);
  assert.deepEqual([...total], [['a', 0], ['b', 10000], ['c', 300]]);
});

test('próximo horário ignora passado, cancelado, concluído e homônimo, e segue repetições', () => {
  const now = new Date(2099, 0, 5, 12, 0);
  const slot = { client: 'Pessoa Um', patientId: 'a', date: '2099-01-05', startMinutes: 540, durationSlots: 4, status: 'confirmed', repeat: 'Não se repete' };
  const next = (...events) => nextAppointment(people, people[0], events, now);
  assert.equal(next(), undefined);
  assert.equal(next(slot), undefined);
  assert.deepEqual(next({ ...slot, startMinutes: 780 }), { date: '2099-01-05', startMinutes: 780 });
  assert.deepEqual(next({ ...slot, repeat: 'Semanalmente' }), { date: '2099-01-12', startMinutes: 540 });
  assert.equal(next({ ...slot, date: '2099-01-06', status: 'canceled' }, { ...slot, date: '2099-01-06', status: 'completed' }, { ...slot, date: '2099-01-06', patientId: 'b' }, { ...slot, date: '2099-01-06', patientId: undefined }), undefined);
});
