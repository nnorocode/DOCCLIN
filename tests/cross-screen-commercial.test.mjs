import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fullDatabaseFixture, clinicalRecord } from './full-database-fixture.mjs';
import { summarize } from '../app/inicio/finance-model.ts';

const wide = { start: '2000-01-01', end: '2100-12-31' };
const orders = 'state:Ordens de Serviço:records';

test('proposta, ordem de serviço e consulta somam no Financeiro e nos Relatórios sem duplicar', async () => {
  const f = await fullDatabaseFixture();
  try {
    await f.write('state:Configurações:integrations', { sales: true });
    await f.write('state:Propostas:records', [['p1', 'Clareamento', 'Serviço', '2026-12-10', '135,50', 'Ativo'], ['p2', 'Outra', 'Serviço', '2026-12-10', '900,00', 'Ativo']]);
    await f.write('gest-stock-records', [['s1', 'Resina', 'Produto', '12', '', 'R$ 5,00', 'Ativo', 'L1', '2099-01-01']]);
    await f.write('gest-clients', [{ id: 'c1', name: 'Cliente fictício' }]);

    const convert = () => f.one("select public.convert_proposal_to_sale($1,'p1','Cliente fictício','Pix',1,'135,50') as r", [f.business]);
    await convert();
    assert.equal((await convert()).r.already_converted, true);

    const order = ['60000000-0000-0000-0000-000000000001', 'Reparo', 'Manutenção', '2026-12-13', 'R$ 64,50', 'Concluída', '0', '1', 'Cliente fictício', '0', '0', 'Pessoa fictícia'];
    const draft = order.with(5, 'Aberta');
    await f.write(orders, [draft]);
    const complete = () => f.one('select public.complete_work_order($1,$2,$3,$4,$5) as r', [f.business, JSON.stringify(order), JSON.stringify(draft), {}, JSON.stringify([{ id: 's1', quantity: '2' }])]);
    await complete();
    assert.equal((await complete()).r.already_completed, true);

    const { r: { data, version } } = await f.one('select public.save_clinical_record($1,$2,$3,0) as r', [f.business, 'c1', clinicalRecord('c1', 'Cliente fictício')]);
    await f.one('select public.finalize_encounter($1,$2,$3,$4,$5) as r', [f.business, 'c1', data, {
      id: randomUUID(), service: 'Limpeza', coverage: { kind: 'Particular' }, installments: 1, paymentMethod: 'Pix', products: [], returnDate: '',
      order: { lines: [{ id: 'l1', name: 'Limpeza', quantity: 1, price: 100, cost: 0 }], materials: [{ id: 's1', quantity: 1 }] },
    }, version]);

    assert.equal(Number((await f.stored('gest-stock-records'))[0][3]), 9);
    assert.deepEqual((await f.stored('state:Propostas:records')).map(row => row[5]), ['Convertida', 'Ativo']);
    const ledger = await f.ledger();
    assert.deepEqual(ledger.map(row => row.source).sort(), ['clinical', 'sale', 'work_order']);
    const report = basis => summarize(ledger.map(row => row.data), wide, basis);
    assert.equal(report('accrual').grossCents, 30000);
    assert.equal(report('accrual').directCostsCents, 1500);
    assert.equal(report('accrual').receivableCents, 30000);
    assert.equal(report('cash').receivedCents, 0);

    const sale = ledger.find(row => row.source === 'sale');
    await f.one('select public.settle_financial_installment($1,$2,$3,$4,$5) as r', [f.business, sale.id, sale.data.installments[0].id, 'settle', sale.version]);
    const after = (await f.ledger()).map(row => row.data);
    assert.equal(summarize(after, wide, 'cash').receivedCents, 13550);
    assert.equal(summarize(after, wide, 'accrual').receivableCents, 16450);

    const rows = await f.stored('state:Vendas:records');
    await assert.rejects(f.write('state:Vendas:records', rows.map(row => row.with(5, 'Cancelado'))), /Estorne/);
    await assert.rejects(f.write('state:Vendas:records', []), /Estorne/);
  } finally { await f.db.close(); }
});
