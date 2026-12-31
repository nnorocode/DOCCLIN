export type PatientChoice = { id: string; name: string; label: string };

/** Opções de paciente. Nomes repetidos recebem telefone, nascimento ou e-mail para diferenciar. */
export function patientChoices(rows: unknown): PatientChoice[] {
  if (!Array.isArray(rows)) return [];
  const patients = (rows as Array<{ id?: unknown; name?: unknown; phone?: unknown; birthday?: unknown; email?: unknown } | null>)
    .flatMap(row => typeof row?.id === "string" && typeof row.name === "string" && row.name.trim() ? [{ ...row, id: row.id, name: row.name.trim() }] : []);
  const same = (name: string) => name.toLocaleLowerCase("pt-BR");
  const totals = new Map<string, number>();
  for (const row of patients) totals.set(same(row.name), (totals.get(same(row.name)) ?? 0) + 1);
  const used = new Set<string>();
  return patients.map(({ id, name, phone, birthday, email }) => {
    const detail = [phone, birthday, email].find((value): value is string => typeof value === "string" && Boolean(value.trim()));
    const base = totals.get(same(name)) === 1 ? name : `${name} · ${detail?.trim() ?? "sem contato"}`;
    let label = base;
    for (let copy = 2; used.has(label); copy++) label = `${base} (${copy})`;
    used.add(label);
    return { id, name, label };
  });
}
