import { appStorage, isRemoteStorage } from './local-store';

export function patientIdForName(name: string): string | undefined {
  const rows = JSON.parse(appStorage.getItem('gest-clients') ?? '[]') as Array<{id:string;name:string}>;
  const matches = rows.filter(row => row.name.trim().toLocaleLowerCase('pt-BR') === name.trim().toLocaleLowerCase('pt-BR'));
  return matches.length === 1 ? matches[0].id : undefined;
}

export function clinicalPatientId(event: {patientId?:string;patientName:string}): string | undefined {
  if (event.patientId) return event.patientId;
  if (!isRemoteStorage()) return patientIdForName(event.patientName) ?? `agenda:${event.patientName.toLocaleLowerCase('pt-BR')}`;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gest-app-toast',{detail:'Vincule um paciente cadastrado ao agendamento antes de abrir o atendimento.'}));
  return undefined;
}
