import test from 'node:test';
import assert from 'node:assert/strict';
import { patientChoices } from '../lib/patient-choices.ts';

test('homônimos aparecem separados e cada opção leva ao paciente certo', () => {
  const choices = patientChoices([
    { id: 'a', name: 'Pessoa Um', phone: '(92) 90000-0001' }, { id: 'b', name: 'pessoa um ', phone: '(92) 90000-0002' },
    { id: 'c', name: 'Pessoa Dois', phone: '(92) 90000-0003' },
    { id: 'd', name: 'Pessoa Três' }, { id: 'e', name: 'Pessoa Três' },
  ]);
  assert.equal(new Set(choices.map(item => item.label)).size, 5);
  assert.equal(choices.find(item => item.label.includes('0002')).id, 'b');
  assert.equal(choices[1].name, 'pessoa um');
  assert.equal(choices[2].label, 'Pessoa Dois');
});

test('telefone compartilhado: o nascimento diferencia, em qualquer ordem da lista', () => {
  const rows = [
    { id: 'a', name: 'Paciente A', phone: '0000', birthday: '01/01/2000' }, { id: 'b', name: 'Paciente A', phone: '00-00', birthday: '02/02/2002' },
    { id: 'c', name: 'Paciente B', phone: '1111', birthday: '03/03/2003' }, { id: 'd', name: 'Paciente B', phone: '1111', birthday: '03/03/2003' }, { id: 'e', name: 'Paciente B' },
  ];
  const labels = list => Object.fromEntries(patientChoices(list).map(item => [item.id, item.label]));
  const found = labels(rows);
  assert.equal(found.a, 'Paciente A · 01/01/2000');
  assert.equal(found.b, 'Paciente A · 02/02/2002');
  assert.equal(found.c, 'Paciente B · 1111 · cadastro c');
  assert.equal(found.e, 'Paciente B · cadastro e');
  assert.equal(new Set(Object.values(found)).size, 5);
  assert.deepEqual(labels(rows.toReversed()), found);
});

test('cadastro vazio ou inválido não oferece nenhum paciente', () => {
  for (const rows of [null, [], {}, [null, { id: 'x' }, { name: 'Sem id' }]]) assert.deepEqual(patientChoices(rows), []);
});
