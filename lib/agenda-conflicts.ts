export type AgendaSlot = {
  id?: number; client?: string; responsible?: string; date?: string; startMinutes: number; durationSlots: number;
  status?: string; attendanceOutcome?: string; repeat?: string;
};
// A DOC IA compara responsáveis sem acento. A Agenda precisa enxergar os mesmos conflitos.
const name = (value?: string) => value?.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR") ?? "";
const repeats = (slot: AgendaSlot) => ["Diariamente", "Semanalmente", "Mensalmente"].includes(slot.repeat ?? "");
const DAY = 86400000;

export function occursOn(slot: AgendaSlot, date: string): boolean {
  const start = slot.date;
  if (!start || date < start) return false;
  if (date === start) return true;
  const days = (Date.parse(date) - Date.parse(start)) / DAY;
  if (slot.repeat === "Diariamente") return true;
  if (slot.repeat === "Semanalmente") return days % 7 === 0;
  if (slot.repeat !== "Mensalmente") return false;
  const [year, month, day] = date.split("-").map(Number);
  return day === Math.min(Number(start.slice(8, 10)), new Date(Date.UTC(year, month, 0)).getUTCDate());
}

/** Primeiro horário ocupado do mesmo responsável. Repetições são conferidas por um ano. */
export function agendaConflict<T extends AgendaSlot>(events: T[], draft: AgendaSlot, ignoreId?: number): { event: T; date: string } | undefined {
  const responsible = name(draft.responsible);
  if (!draft.date || draft.status === "canceled" || !responsible || responsible === "sem responsavel") return undefined;
  const end = draft.startMinutes + draft.durationSlots * 15;
  const busy = events.filter(event => event.id !== ignoreId && event.status !== "canceled" && event.attendanceOutcome !== "missed"
    && name(event.responsible) === responsible
    && event.startMinutes < end && draft.startMinutes < event.startMinutes + event.durationSlots * 15);
  if (!busy.length) return undefined;
  const first = Date.parse(draft.date);
  for (let day = 0; day <= (repeats(draft) ? 366 : 0); day++) {
    const date = new Date(first + day * DAY).toISOString().slice(0, 10);
    if (!occursOn(draft, date)) continue;
    const event = busy.find(item => occursOn(item, date));
    if (event) return { event, date };
  }
  return undefined;
}
