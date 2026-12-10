import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalStorageKey } from '../lib/storage-key-aliases.ts';
import { storageModule } from '../lib/storage-contract.ts';

test('updated frontend keys retain the existing backend namespace and permissions', () => {
  const cases = [
    ['gest-module-Vendas','state:Vendas:records','sales'],
    ['gest-support-contacts','state:Atendimento:contacts','support'],
    ['gest-crm-leads','state:CRM:leads','crm'],
    ['gest-workflow-tasks','state:Tarefas:cards','tasks'],
    ['gest-finance-settings','state:Financeiro:settings','finance'],
    ['gest-purchase-quotes','state:Compras:quotes','purchases'],
    ['gest-record-inputs-Estoque-stock-123','state:Estoque:inputs:stock-123','inventory'],
  ];
  for(const [input,expected,module] of cases) {
    assert.equal(canonicalStorageKey(input), expected);
    assert.equal(storageModule(expected), module);
    assert.equal(canonicalStorageKey(expected), expected);
  }
  assert.equal(canonicalStorageKey('gest-theme'),'gest-theme');
  assert.equal(storageModule('gest-theme'),undefined);
});
