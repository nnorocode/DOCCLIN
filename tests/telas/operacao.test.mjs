import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens } from './ambiente.mjs';
import { open } from './dados.mjs';

let screens, db;
before(async () => { screens = await startScreens({ port: 3958 }); db = screens.backend; });
after(() => screens?.close());
const state = async key => { const [row] = await db.admin('select value from public.business_state where state_key=$1', [key]); return row && JSON.parse(row.value); };
// PNG de 1 x 1 pixel.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('Compras: compara as cotações, mostra o menor preço e a variação, e guarda o fornecedor certo entre homônimos', async () => {
  const page = await screens.signIn('owner');
  await open(page, 'Operação', 'Compras');
  for (const price of ['25', '20', '22']) {
    await page.getByRole('button', { name: 'Registrar cotação' }).click();
    const form = page.locator('form.finance-dialog');
    await form.getByLabel('Produto').fill('Resina A2');
    await form.getByLabel('Fornecedor').fill('Fornecedor Alfa');
    await form.getByLabel('Preço (R$)').fill(price);
    await form.getByRole('button', { name: 'Salvar cotação' }).click();
    await form.waitFor({ state: 'detached' });
  }
  const check = async () => {
    await page.getByRole('button', { name: /^Cotações: 3\./ }).waitFor();
    await page.getByRole('button', { name: /^Menor preço: R\$\s20,00/ }).waitFor();
    await page.getByRole('button', { name: /^Variação: 10%/ }).waitFor();
    assert.deepEqual((await page.locator('.purchase-quote-price strong').allInnerTexts()).map(text => text.replace(/\s/g, ' ')), ['R$ 22,00', 'R$ 20,00', 'R$ 25,00']);
  };
  await check();
  await page.reload();
  await open(page, 'Operação', 'Compras');
  await check();
  const saved = await db.admin("select state_key,value from public.business_state where value like '%Resina A2%'");
  assert.equal(saved.length, 1);
  assert.equal(new Set((JSON.parse(saved[0].value)).map(quote => quote.id)).size, 3);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Precificação: R$ 100 por quatro unidades e margem de 20% sugerem R$ 31,25, e o item vai uma vez para o Catálogo', async () => {
  const page = await screens.signIn('owner');
  await open(page, 'Gestão', 'Precificação');
  const field = name => page.locator('.v2-page label').filter({ hasText: name }).locator('input').first();
  await page.getByPlaceholder('Ex.: Shampoo premium').fill('Kit clareamento');
  await field(/Valor total da compra/).fill('100');
  await field(/Unidades recebidas/).fill('4');
  await field(/Margem de lucro desejada/).fill('20');
  await page.getByRole('button', { name: /^Custo base: R\$\s25,00/ }).waitFor();
  await page.getByRole('button', { name: /^Preço sugerido: R\$\s31,25/ }).waitFor();
  await page.getByRole('button', { name: /^Adicionar à lista/ }).click();
  await page.waitForTimeout(600);
  await open(page, 'Comercial', 'Catálogo');
  const row = page.locator('tbody tr').filter({ hasText: 'Kit clareamento' });
  await row.waitFor();
  assert.equal(await row.count(), 1);
  assert.match((await row.innerText()).replace(/\s/g, ' '), /R\$ 31,25/);
  await page.reload();
  await open(page, 'Comercial', 'Catálogo');
  await row.waitFor();
  await open(page, 'Gestão', 'Precificação');
  await field(/Margem de lucro desejada/).fill('100');
  await page.waitForTimeout(300);
  const text = await page.locator('.v2-page').innerText();
  assert.doesNotMatch(text, /Infinity|NaN|∞/);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Documentos: o mesmo arquivo em dois cadastros ocupa um lugar só, reabre depois de sair e respeita os filtros', async () => {
  const page = await screens.signIn('owner');
  await open(page, 'Operação', 'Documentos');
  const upload = async (name, category, client) => {
    await page.getByRole('button', { name: 'Novo documento' }).click();
    const form = page.locator('.v2-dialog');
    await form.locator('input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
    await form.locator('input[name=Nome]').fill(name);
    await form.locator('input[name=Categoria]').fill(category);
    if (client) await form.locator('input[name=Cliente]').fill(client);
    await form.getByRole('button', { name: 'Salvar alterações' }).click();
    await form.waitFor({ state: 'detached' });
  };
  await upload('Alvará', 'Interno');
  await upload('Termo assinado', 'Contrato', 'Pessoa Alfa');
  const check = async () => {
    await page.getByRole('button', { name: /^Total de arquivos: 2\./ }).waitFor();
    await page.getByRole('button', { name: /^Vinculados a clientes: 1\./ }).waitFor();
    await page.getByRole('button', { name: /^Arquivos da empresa: 1\./ }).waitFor();
  };
  await check();
  await page.waitForTimeout(800);
  const files = await db.admin('select name from storage.objects');
  assert.equal(files.length, 1);
  assert.match(files[0].name, new RegExp(`^${db.business}/documents/[0-9a-f]{64}\\.png$`));
  assert.doesNotMatch(JSON.stringify(await state('gest-document-records')), /base64/, 'o arquivo não vai para dentro do banco');
  await page.reload();
  await open(page, 'Operação', 'Documentos');
  await check();
  await page.getByPlaceholder(/Buscar/).last().fill('Termo');
  assert.equal(await page.getByText('Alvará').count(), 0);
  await page.getByText('Termo assinado').first().waitFor();
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Ficha: mudar o nome do equipamento também muda a lista', async () => {
  await db.seed({ 'state:Manutenção:records': [['m1', 'Autoclave', 'Esterilização', '2099-01-01', 'R$ 100,00', 'Ativo'], ['m2', 'Compressor', 'Ar', '2099-01-01', 'R$ 50,00', 'Ativo']] });
  const page = await screens.signIn('owner');
  await open(page, 'Operação', 'Manutenção');
  await page.locator('tbody tr').filter({ hasText: 'Autoclave' }).locator('button').first().click();
  const details = page.locator('.client-record-fields');
  await details.getByText('Autoclave').waitFor();
  assert.match(await details.innerText(), /Esterilização/);
  await page.getByRole('button', { name: 'Editar equipamento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar equipamento' });
  await dialog.locator('label').filter({ hasText: 'Equipamento' }).locator('input').first().fill('Autoclave 21 litros');
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.getByRole('heading', { name: 'Autoclave 21 litros' }).waitFor();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await page.locator('tbody tr').filter({ hasText: 'Autoclave 21 litros' }).waitFor();
  await page.waitForTimeout(800);
  assert.deepEqual((await db.stored('state:Manutenção:records')).map(row => row[1]), ['Autoclave 21 litros', 'Compressor']);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});
