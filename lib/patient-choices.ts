export type PatientChoice = { id: string; name: string; label: string };

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const fold = (value: string) => value.toLocaleLowerCase("pt-BR");

/**
 * Opções de paciente. Nomes repetidos recebem o primeiro dado que só aquela pessoa tem: telefone, nascimento ou e-mail.
 * Sem um dado exclusivo, entra o que houver e o código do cadastro. O rótulo não depende da ordem da lista.
 */
export function patientChoices(rows: unknown): PatientChoice[] {
  if (!Array.isArray(rows)) return [];
  const patients = (rows as Array<{ id?: unknown; name?: unknown; phone?: unknown; birthday?: unknown; email?: unknown } | null>)
    .flatMap(row => typeof row?.id === "string" && text(row.name) ? [{ id: row.id, name: text(row.name), details: [text(row.phone), text(row.birthday).replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1"), text(row.email)] }] : []);
  const groups = new Map<string, typeof patients>();
  for (const row of patients) groups.set(fold(row.name), [...(groups.get(fold(row.name)) ?? []), row]);
  const key = (value: string, field: number) => field === 0 ? value.replace(/\D/g, "") || value : fold(value);
  return patients.map(({ id, name, details }) => {
    const others = groups.get(fold(name))!.filter(row => row.id !== id);
    if (!others.length) return { id, name, label: name };
    const own = details.find((value, field) => value && others.every(row => key(row.details[field], field) !== key(value, field)));
    const label = own ? [name, own] : [name, ...details.filter(Boolean).slice(0, 1), `cadastro ${id}`];
    return { id, name, label: label.join(" · ") };
  });
}
