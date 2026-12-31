import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startScreens, today } from './ambiente.mjs';
import { appointment, open, patient } from './dados.mjs';

let screens, db;
before(async () => {
  screens = await startScreens({ port: 3959 });
  db = screens.backend;
  await db.seed({
    'gest-clients': [patient('ana', 'Ana Teste'), patient('bia', 'Bia Teste')],
    'gest-agenda-events': [appointment(1, 'Ana Teste', 'ana', 540), appointment(2, 'Bia Teste', 'bia', 600, { service: 'Canal' })],
  });
});
after(() => screens?.close());
const state = key => db.stored(key);
const until = async (read, message) => { for (let i = 0; i < 60; i++) { const value = await read(); if (value) return value; await new Promise(done => setTimeout(done, 100)); } assert.fail(message); };
const text = async locator => (await locator.innerText()).replace(/\s/g, ' ');
const fill = async (page, title, values, submit = 'Salvar alterações') => {
  const dialog = page.getByRole('dialog', { name: title }).or(page.locator('.v2-dialog').filter({ hasText: title })).last();
  for (const [name, value] of Object.entries(values)) await dialog.locator(`[name="${name}"]`).fill(value);
  await dialog.getByRole('button', { name: submit }).click();
  await dialog.waitFor({ state: 'detached' });
};

test('CRM: cria, arrasta até convertido, edita, renomeia etapa e exclui o lead de verdade', async () => {
  const page = await screens.signIn('owner');
  await open(page, 'Atendimento', 'CRM');
  const board = page.getByLabel('Funil comercial em Kanban');
  const column = name => board.locator('article').filter({ has: page.locator('header strong', { hasText: new RegExp(`^${name}$`) }) });
  for (const [name, value] of [['Lead Um', '1500'], ['Lead Dois', '500,50']]) {
    await page.getByRole('button', { name: 'Novo lead', exact: true }).click();
    await fill(page, 'Novo lead', { 'Nome / título': name, Origem: 'Instagram', Objetivo: 'Clareamento', Valor: value, Responsável: 'Diretora Teste' });
  }
  await page.getByRole('button', { name: /^Leads ativos: 2/ }).waitFor();
  await page.getByRole('button', { name: /^Valor em aberto: R\$\s2\.000,50/ }).waitFor();

  await column('Captação').getByRole('button', { name: /Lead Um/ }).dragTo(column('Primeiro contato'));
  await until(async () => (await state('state:CRM:leads'))?.find(row => row.name === 'Lead Um')?.stage === 'Primeiro contato', 'o arraste não foi salvo');
  // As últimas etapas ficam fora da área visível: o arraste rola o quadro.
  await column('Convertido').scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('.shelf-kanban-crm .shelf-kanban-card')].find(item => item.textContent.includes('Lead Um'));
    const target = [...document.querySelectorAll('.shelf-kanban-crm > article')].find(item => item.querySelector('header strong').textContent === 'Convertido');
    const dataTransfer = new DataTransfer();
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
    return new Promise(done => setTimeout(() => { target.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer })); done(); }, 100));
  });
  await page.getByRole('button', { name: /^Conversão: 50%/ }).waitFor();
  await page.getByRole('button', { name: /^Valor convertido: R\$\s1\.500,00/ }).waitFor();
  await page.getByRole('button', { name: /^Valor em aberto: R\$\s500,50/ }).waitFor();

  await board.getByRole('button', { name: /Lead Dois/ }).click();
  await page.getByText('Clareamento').waitFor();
  assert.match(await text(page.locator('.detail-metrics')), new RegExp(today().split('-').reverse().join('/')));
  await page.getByRole('button', { name: /^Editar/ }).click();
  await fill(page, 'Editar lead', { 'Nome / título': 'Lead Dois Editado', Valor: '800' });
  await page.getByRole('heading', { name: 'Lead Dois Editado' }).waitFor();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await page.getByRole('button', { name: /^Valor em aberto: R\$\s800,00/ }).waitFor();

  await page.getByRole('button', { name: 'Configurar etapas do CRM' }).click();
  const settings = page.getByRole('dialog', { name: 'Etapas do CRM' });
  await settings.locator('.workflow-stage-list input').first().fill('Convertido');
  await settings.getByRole('button', { name: 'Salvar configuração' }).click();
  await page.getByText('Duas etapas não podem ter o mesmo nome.').waitFor();
  await settings.locator('.workflow-stage-list input').first().fill('Chegada');
  await settings.getByRole('button', { name: 'Salvar configuração' }).click();
  await column('Chegada').getByRole('button', { name: /Lead Dois Editado/ }).waitFor();
  await until(async () => (await state('state:CRM:stages'))?.[0] === 'Chegada', 'a etapa não foi salva');
  await page.reload();
  await open(page, 'Atendimento', 'CRM');
  await column('Chegada').getByRole('button', { name: /Lead Dois Editado/ }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Excluir', exact: true }).click();
  await column('Chegada').waitFor();
  assert.equal(await board.getByText('Lead Dois Editado').count(), 0);
  assert.deepEqual((await state('state:CRM:leads')).map(row => row.name), ['Lead Um']);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('Mensagens: registra o atendimento completo, muda a etapa e mostra o histórico verdadeiro do paciente', async () => {
  const page = await screens.signIn('owner');
  const openInbox = async () => { await open(page, 'Atendimento', 'Mensagens'); await page.getByRole('button', { name: 'Atendimentos registrados', exact: true }).click(); };
  await openInbox();
  await page.getByRole('button', { name: 'Nova conversa' }).click();
  await fill(page, 'Novo atendimento', { Pessoa: 'Ana Teste', WhatsApp: '92999990000', Registro: 'Dúvida sobre retorno', Responsável: 'Diretora Teste', 'Data prevista para retorno': '2099-01-10', Descrição: 'Prefere ligação à tarde.' });
  const chat = page.locator('.support-chat');
  await chat.getByText('Prefere ligação à tarde.').waitFor();
  assert.doesNotMatch(await text(chat), /Demonstração|simulação/);

  await chat.locator('header .lab-select-trigger').click();
  await page.getByRole('option', { name: 'Responder hoje' }).click();
  await page.getByRole('button', { name: /^A responder: 1/ }).waitFor();
  // Sem o WhatsApp conectado o texto não pode parecer enviado.
  await chat.getByLabel('Mensagem preparada').fill('Olá, Ana');
  await chat.getByRole('button', { name: 'Enviar mensagem' }).click();
  await page.getByText(/Conecte o provedor de mensagens/).waitFor();
  assert.equal(await chat.getByLabel('Mensagem preparada').inputValue(), 'Olá, Ana');
  assert.equal(await state('state:Atendimento:messages'), null);

  await chat.getByRole('button', { name: 'Abrir histórico de Ana Teste' }).click();
  const history = page.getByRole('dialog', { name: 'Histórico de Ana Teste' });
  await history.getByText('Consulta · Limpeza').waitFor();
  const content = await text(history);
  assert.doesNotMatch(content, /12\.800|3\.250|VND|Canal/);
  assert.match(content, /Total recebido R\$ 0,00/);
  await history.getByRole('button', { name: 'Voltar à conversa' }).first().click();

  await page.reload();
  await openInbox();
  await page.getByRole('button', { name: 'Visualizar em Kanban' }).click();
  const column = name => page.getByLabel('Atendimentos em Kanban').locator(':scope > article').filter({ has: page.locator('header strong', { hasText: new RegExp(`^${name}$`) }) });
  await column('Responder hoje').getByText('Ana Teste').waitFor();
  await column('Responder hoje').locator('.support-kanban-card').dragTo(column('Em atendimento').locator('header'));
  await column('Em atendimento').getByText('Ana Teste').waitFor();
  const [saved] = await until(async () => { const rows = await state('state:Atendimento:contacts'); return rows?.[0]?.stage === 'Em atendimento' && rows; }, 'a etapa não foi salva');
  assert.equal(saved.detail, 'Prefere ligação à tarde.');
  assert.equal(saved.returnDate, '2099-01-10');
  assert.deepEqual(page.problems, []);
  await page.context().close();
});
