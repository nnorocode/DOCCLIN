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

test('cadastro vazio ou inválido não oferece nenhum paciente', () => {
  for (const rows of [null, [], {}, [null, { id: 'x' }, { name: 'Sem id' }]]) assert.deepEqual(patientChoices(rows), []);
});
