import { occursOn, type AgendaSlot } from "./agenda-conflicts.ts";
import type { FinanceTransaction } from "../app/inicio/finance-model";

type Person = { id: string; name: string };
type Appointment = AgendaSlot & { client?: string; patientId?: string };
const same = (name = "") => name.trim().toLocaleLowerCase("pt-BR");

/** Liga um registro ao paciente pelo vínculo. O nome só serve quando pertence a uma única pessoa. */
export function patientMatcher(patients: Person[]) {
  const ids = new Map<string, string | undefined>();
  for (const { id, name } of patients) ids.set(same(name), ids.has(same(name)) ? undefined : id);
  return (patient: Person, linkedId: string | undefined, name: string | undefined) => linkedId ? linkedId === patient.id : ids.get(same(name)) === patient.id;
}

/** Valor recebido de cada paciente, em centavos. */
export function patientReceived(patients: Person[], transactions: FinanceTransaction[]): Map<string, number> {
  const belongs = patientMatcher(patients);
  const income = transactions.filter(row => row.kind === "income" && !row.cancelled);
  return new Map(patients.map(patient => [patient.id, income
    .filter(row => belongs(patient, row.clinicalPatientId, row.customer))
    .reduce((sum, row) => sum + row.installments.filter(part => part.status === "paid").reduce((value, part) => value + part.amountCents, 0), 0)]));
}

/** Próximo horário marcado, a partir de agora, em até um ano. */
export function nextAppointment(patients: Person[], patient: Person, events: Appointment[], now = new Date()): { date: string; startMinutes: number } | undefined {
  const belongs = patientMatcher(patients);
  const own = events.filter(event => event.date && !["canceled", "completed"].includes(event.status ?? "") && !event.attendanceOutcome && belongs(patient, event.patientId, event.client));
  if (!own.length) return undefined;
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (let day = 0; day <= 366; day++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day).toLocaleDateString("en-CA");
    const starts = own.filter(event => occursOn(event, date) && (day > 0 || event.startMinutes >= minutes)).map(event => event.startMinutes);
    if (starts.length) return { date, startMinutes: Math.min(...starts) };
  }
  return undefined;
}
