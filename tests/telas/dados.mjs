export { today } from './ambiente.mjs';
import { today } from './ambiente.mjs';

/** Dados fictícios no formato que as telas gravam. */
export const patient = (id, name, extra = {}) => ({ id, initials: 'PF', name, email: '', type: 'Paciente', contact: '', relative: '', total: '', status: 'Ativo', source: '', ...extra });
export const appointment = (id, client, patientId, startMinutes, extra = {}) => ({ id, column: 2, date: today(), startMinutes, durationSlots: 4, daySpan: 1, tone: 'blue', title: `Consulta ${id}`, person: client, client, patientId, initials: 'PF', responsible: 'employee', priority: 'Média', reminder: '', repeat: 'Não se repete', service: 'Limpeza', status: 'confirmed', eventType: 'consulta', ...extra });
export const service = (id, name, price) => [id, name, 'Serviço', '2026-12-01', price, 'Ativo'];
export const stock = (id, name, quantity, price, lot) => [id, name, 'Produto', quantity, '', price, 'Ativo', lot, '2099-01-01'];

/** Abre uma tela pelo menu lateral. */
export async function open(page, section, name) {
  await page.locator('nav').getByRole('button', { name: 'Início', exact: true }).waitFor();
  // Só o menu: Relatórios também tem uma aba "Estoque" dentro de um nav.
  const item = page.locator('nav').filter({ has: page.getByRole('button', { name: 'Início', exact: true }) }).getByRole('button', { name, exact: true }).first();
  if (section && !await item.isVisible()) await page.locator('nav').getByRole('button', { name: section, exact: true }).first().click();
  await item.click();
}
