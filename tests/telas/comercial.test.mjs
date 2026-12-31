import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { open, patient, stock } from './dados.mjs';

let screens, db, page;
before(async () => {
  screens = await startScreens({ port: 3953 }); db = screens.backend;
  await db.seed({
    'state:Configurações:integrations': { sales: true },
    'gest-clients': [patient('p1', 'Pessoa Alfa')],
    'gest-stock-records': [stock('s1', 'Resina', '20', 'R$ 5,00', 'L1')],
  });
  page = await screens.signIn('owner');
});
after(() => screens?.close());

const text = () => page.locator('main.v2-page').innerText().then(value => value.replaceAll('\u00a0', ' '));
const ledger = () => db.admin('select source,amount_cents::int as cents,data from public.financial_transactions order by source');

test('proposta criada na tela vira uma venda em três parcelas', async () => {
  await open(page, 'Comercial', 'Propostas');
  await page.getByRole('button', { name: 'Nova proposta' }).click();
  const form = page.locator('form.v2-dialog');
  const names = await form.locator('input[name],textarea[name]').evaluateAll(fields => fields.map(field => [field.name, field.type, field.required]));
  for (const [name, type] of names) {
    const value = /valor|preço/i.test(name) ? '300,00' : /cliente/i.test(name) ? 'Pessoa Alfa' : type === 'date' ? undefined : type === 'number' ? undefined : 'Clareamento';
    if (value) await form.locator(`[name="${name}"]`).fill(value);
  }
  await form.locator('button[type=submit]').click();
  await form.waitFor({ state: 'detached' });
  await page.locator('tbody tr').filter({ hasText: 'Clareamento' }).getByRole('button', { name: 'Ver detalhes' }).click();
  await page.getByRole('button', { name: 'Converter em venda' }).click();
  await form.locator('[name="Cliente"]').fill('Pessoa Alfa');
  await form.locator('[name="Parcelas"]').evaluate(field => field.tagName).then(tag => tag === 'SELECT' ? form.locator('[name="Parcelas"]').selectOption('3') : form.locator('[name="Parcelas"]').fill('3'));
  await form.getByRole('button', { name: 'Confirmar conversão' }).click();
  await form.waitFor({ state: 'detached' });
  const rows = await ledger();
  assert.deepEqual(rows.map(row => [row.source, row.cents, row.data.installments.length]), [['sale', 30000, 3]]);
  assert.match((await db.stored('state:Propostas:records'))[0][5], /Convertida/);
  await open(page, 'Comercial', 'Vendas');
  await page.locator('tbody tr').filter({ hasText: 'Clareamento' }).waitFor();
  assert.match(await text(), /Total vendido\s+R\$ 300,00/);
});

test('ordem de serviço concluída na tela baixa o material e entra no Financeiro e nos Relatórios', async () => {
  await open(page, 'Operação', 'Ordens de Serviço');
  await page.getByRole('button', { name: 'Nova ordem de serviço' }).click();
  const form = page.locator('form.v2-dialog');
  for (const [name, value] of Object.entries({ 'Nome / título': 'Reparo', Tipo: 'Manutenção', Responsável: 'Pessoa Equipe', Valor: '64,50', 'Cliente (opcional)': 'Pessoa Alfa', Descrição: 'Troca de peça' })) await form.locator(`[name="${name}"]`).fill(value);
  await form.locator('[name="Status"]').selectOption('Concluída');
  await form.getByRole('button', { name: 'Adicionar material' }).click();
  await form.locator('section select').first().selectOption({ index: 1 });
  await form.locator('section input').first().fill('2');
  await form.locator('button[type=submit]').click();
  await form.waitFor({ state: 'detached' });
  assert.deepEqual((await ledger()).map(row => [row.source, row.cents]), [['sale', 30000], ['work_order', 6450]]);
  assert.equal(Number((await db.stored('gest-stock-records'))[0][3]), 18);
  await page.locator('tbody tr').filter({ hasText: 'Reparo' }).getByRole('button', { name: 'Ver detalhes' }).click();
  assert.match(await text(), /Responsável\s+Pessoa Equipe/);

  await open(page, 'Gestão', 'Financeiro');
  await page.getByText('R$ 364,50').first().waitFor();
  assert.match(await text(), /Contas a receber\s+R\$ 364,50/);
  await open(page, 'Gestão', 'Relatórios');
  // Os cartões de Relatórios arredondam para reais inteiros: 364,50 de faturamento e 354,50 de lucro.
  await page.getByText(/^R\$\s365$/).first().waitFor();
  assert.match(await text(), /Lucro\s+R\$ 355/);
  await open(page, 'Operação', 'Estoque');
  await page.locator('tbody tr').filter({ hasText: 'Resina' }).filter({ hasText: '18' }).waitFor();
  assert.deepEqual(page.problems, []);
});

test('parcela recebida e estornada na tela muda os totais e volta a ficar em aberto', async () => {
  await open(page, 'Gestão', 'Financeiro');
  await page.getByRole('button', { name: 'A receber', exact: true }).click();
  const rows = page.locator('.finance-table tbody tr').filter({ hasText: 'Clareamento' });
  await rows.first().waitFor();
  assert.equal(await rows.count(), 3);
  assert.match(await text(), /Em aberto\s+R\$ 364,50/);
  const first = rows.filter({ hasText: '1/3' });
  await first.getByRole('button', { name: 'Receber' }).click();
  await page.getByRole('dialog', { name: 'Confirmar baixa da parcela' }).getByRole('button', { name: 'Confirmar baixa' }).click();
  await page.getByText('Parcela liquidada com sucesso.').waitFor();
  await first.getByTitle('Estornar').waitFor();
  assert.match(await text(), /Em aberto\s+R\$ 264,50/);
  assert.match(await text(), /Liquidado\s+R\$ 100,00/);
  const statuses = async () => (await ledger()).find(row => row.source === 'sale').data.installments.map(item => item.status);
  assert.deepEqual(await statuses(), ['paid', 'pending', 'pending']);
  await first.getByTitle('Estornar').click();
  await page.getByRole('dialog', { name: 'Estornar pagamento?' }).getByRole('button', { name: 'Confirmar estorno' }).click();
  await first.getByRole('button', { name: 'Receber' }).waitFor();
  assert.deepEqual(await statuses(), ['pending', 'pending', 'pending']);
  assert.match(await text(), /Em aberto\s+R\$ 364,50/);
  await rows.filter({ hasText: '3/3' }).getByTitle('Cancelar parcela').click();
  const dialog = page.getByRole('dialog', { name: 'Cancelar parcela?' });
  await dialog.getByText(/parcela 3\/3, R\$\s100,00.*Não é possível reativá-la/).waitFor();
  if (process.env.TELAS_FOTOS) await page.screenshot({ path: `${process.env.TELAS_FOTOS}/cancelar.png` });
  await dialog.getByRole('button', { name: 'Voltar' }).click();
  assert.deepEqual(await statuses(), ['pending', 'pending', 'pending']);
  await rows.filter({ hasText: '3/3' }).getByTitle('Cancelar parcela').click();
  await dialog.getByRole('button', { name: 'Confirmar cancelamento' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(await statuses(), ['pending', 'pending', 'cancelled']);
  assert.match(await text(), /Em aberto\s+R\$ 264,50/);
  assert.deepEqual(page.problems, []);
});
