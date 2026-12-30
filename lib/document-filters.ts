export function documentLinks(row: string[]) {
  const links = [];
  if (row[7]?.trim()) links.push("Cliente");
  if (row[8]?.trim()) links.push("Venda / serviço");
  return links.length ? links : ["Sem vínculo"];
}

export function matchesDocument(row: string[], category: string, type: string, link: string) {
  return (category === "Todos" || row[2] === category)
    && (type === "Todos" || row[4] === type)
    && (link === "Todos" || documentLinks(row).includes(link));
}
export function documentMetric(label: string, rows: string[][], today = new Date()) {
  if (label === "Vinculados a clientes") return rows.filter(row => row[7]?.trim()).length;
  if (label === "Arquivos da empresa") return rows.filter(row => !row[7]?.trim()).length;
  if (label !== "Uploads recentes") return rows.length;
  const end = Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());
  return rows.filter(row => {
    const [day,month,year] = (row[10] || row[3] || "").split("/").map(Number);
    const elapsed = end - Date.UTC(year,month-1,day);
    return elapsed >= 0 && elapsed < 7 * 86400000;
  }).length;
}
