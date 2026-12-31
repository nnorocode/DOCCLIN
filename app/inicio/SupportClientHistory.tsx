"use client";
import { ChevronLeft } from "lucide-react";
import { money, readData } from "../../lib/operational-data";
import { patientMatcher, patientReceived } from "../../lib/patient-summary";
import { useAccess } from "./AccessControl";
import type { FinanceTransaction } from "./finance-model";

type Patient = { id: string; name: string; email?: string; phone?: string; status?: string; birthday?: string };
type Appointment = { id: number; date?: string; client?: string; patientId?: string; title?: string; service?: string; status?: string; attendanceOutcome?: string };
const statusLabels: Record<string, string> = { confirmed: "Confirmado", canceled: "Cancelado", postponed: "Postergado", completed: "Concluído", missed: "Não realizado" };
const day = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR");

/** Consultas e pagamentos reais do paciente vinculado à conversa. */
export function SupportClientHistory({ patient, transactions, onClose }: { patient: Patient; transactions: FinanceTransaction[]; onClose: () => void }) {
  const access = useAccess();
  const patients = readData<Patient[]>("gest-clients", []);
  const belongs = patientMatcher(patients);
  const seesFinance = access.allowed("Financeiro") || access.allowed("Vendas");
  const entries = [
    ...(access.allowed("Agenda") ? readData<Appointment[]>("gest-agenda-events", []) : [])
      .filter((event) => event.date && belongs(patient, event.patientId, event.client))
      .map((event) => ({ id: `agenda-${event.id}`, date: event.date!, title: `Consulta · ${event.service || event.title || "Atendimento"}`, detail: statusLabels[event.status === "canceled" ? "canceled" : event.attendanceOutcome ?? event.status ?? ""] ?? "A confirmar" })),
    ...(seesFinance ? transactions : [])
      .filter((row) => row.kind === "income" && belongs(patient, row.clinicalPatientId, row.customer))
      .map((row) => ({ id: `finance-${row.id}`, date: row.competenceDate, title: row.description, detail: `${money(row.grossCents / 100)} · ${row.paymentMethod}${row.installments.length > 1 ? ` · ${row.installments.length} parcelas` : ""}${row.cancelled ? " · Cancelado" : row.installments.every((part) => part.status === "paid") ? " · Recebido" : " · Pendente"}` })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return <div className="support-client-history-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="support-client-history" role="dialog" aria-modal="true" aria-label={`Histórico de ${patient.name}`}>
      <header><button type="button" className="lab-create-activity" onClick={onClose}><ChevronLeft size={16} />Voltar à conversa</button><div><small>HISTÓRICO DO CLIENTE</small><h2>{patient.name}</h2><p>{[patient.phone, patient.email].filter(Boolean).join(" · ") || "Sem contato cadastrado"}</p></div></header>
      <div className="support-client-history-summary">
        <article><small>Data de nascimento</small><strong>{patient.birthday ? day(patient.birthday) : "Não informada"}</strong></article>
        <article><small>Total recebido</small><strong>{seesFinance ? money((patientReceived(patients, transactions).get(patient.id) ?? 0) / 100) : "Sem acesso"}</strong></article>
        <article><small>Status</small><strong>{patient.status || "Ativo"}</strong></article>
      </div>
      <h3>Atendimentos e pagamentos</h3>
      <div className="support-client-history-list">{entries.map((entry) => <article key={entry.id}><i /><div><strong>{entry.title}</strong><small>{entry.detail}</small></div><time>{day(entry.date)}</time></article>)}{entries.length === 0 ? <p>Sem registro</p> : null}</div>
      <footer><button type="button" className="lab-create-activity" onClick={onClose}>Voltar à conversa</button></footer>
    </section>
  </div>;
}
