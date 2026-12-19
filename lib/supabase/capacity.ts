import { getSupabase } from "./client";

type Resource = "Clientes" | "Catálogo" | "Usuários" | "Arquivos";
const messages: Record<Resource,string> = {
  Clientes: "Limite de pacientes do plano atingido. Consulte Limites no menu lateral.",
  Catálogo: "Limite de produtos e serviços do plano atingido. Consulte Limites no menu lateral.",
  Usuários: "Limite de usuários ativos atingido. Desative um usuário antes de adicionar outro.",
  Arquivos: "Limite de arquivos do plano excedido. Libere espaço antes de enviar.",
};

// Early feedback only. The database serializes concurrent writes per clinic.
export async function checkCapacity(business:string, resource:Resource, amount=1) {
  const db = getSupabase();
  if (!db || !business) throw new Error("Clínica indisponível.");
  const { data, error } = await db.rpc("clinic_usage", {business});
  if(error || !Array.isArray(data?.records)) throw new Error("Não foi possível consultar os limites. Tente novamente.");
  const record = data.records.find((row:{label:string}) => row.label===resource);
  if(record?.quota!=null && record.used+amount>record.quota) throw new Error(messages[resource]);
}
