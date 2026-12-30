type Appointment = {
  id: number; patientId?: string; client: string; date?: string; startMinutes?: number;
  status?: string; attendanceOutcome?: string; eventType?: string;
};
type Contact = { person: string; clientId?: string };
const id = (value?: string) => value?.replace(/^#CL-/, "");
const name = (value?: string) => value?.trim().toLocaleLowerCase("pt-BR");

export function appointmentFilters(events: Appointment[], directory: {id:string;name:string}[], returns: {id:number;date:string}[], today: string) {
  const names = new Map<string, string | null>();
  for (const client of directory) {
    const key = name(client.name);
    if (key) names.set(key, names.has(key) ? null : id(client.id) ?? null);
  }
  const byPatient = new Map<string, Appointment[]>();
  for (const event of events) {
    if (event.eventType && event.eventType !== "consulta") continue;
    const patient = id(event.patientId) || names.get(name(event.client) ?? "");
    if (!patient || !event.date) continue;
    const group = byPatient.get(patient) ?? [];
    group.push(event);
    byPatient.set(patient, group);
  }
  const deadlines = new Map(returns.map(entry => [entry.id, entry.date]));
  const states = new Map<string, Set<string>>();
  for (const [patient, group] of byPatient) {
    group.sort((a,b) => b.date!.localeCompare(a.date!) || (b.startMinutes ?? 0) - (a.startMinutes ?? 0));
    const last = group[0];
    const status = last.status === "canceled" ? last.status : last.attendanceOutcome ?? last.status;
    const filters = new Set<string>();
    if (status === "missed") filters.add("Agendaram e faltaram");
    if (status === "missed" || status === "canceled" || status === "postponed") filters.add("Sem remarcação");
    if (status === "completed" && (deadlines.get(last.id) ?? "") >= today) filters.add("Retornos no prazo");
    states.set(patient, filters);
  }
  return (contact: Contact, filter: string) => {
    const patient = id(contact.clientId) || names.get(name(contact.person) ?? "");
    if (!patient) return false;
    return filter === "Sem agendamento" ? !states.has(patient) : states.get(patient)?.has(filter) ?? false;
  };
}
