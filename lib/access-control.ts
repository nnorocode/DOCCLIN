export const appModules = [
  ["home", "Início", "Principal"], ["assistant", "Assistente", "Principal"],
  ["agenda", "Agenda", "Minha rotina"], ["tasks", "Tarefas", "Minha rotina"], ["projects", "Projetos", "Minha rotina"],
  ["clients", "Clientes", "Atendimento"], ["clinical", "Prontuário", "Atendimento"], ["crm", "CRM", "Atendimento"], ["support", "Atendimento", "Atendimento"],
  ["proposals", "Propostas", "Comercial"], ["sales", "Vendas", "Comercial"], ["catalog", "Catálogo", "Comercial"],
  ["inventory", "Estoque", "Operação"], ["maintenance", "Manutenção", "Operação"], ["documents", "Documentos", "Operação"],
  ["work_orders", "Ordens de Serviço", "Operação"], ["purchases", "Compras", "Operação"], ["suppliers", "Fornecedores", "Operação"],
  ["finance", "Financeiro", "Gestão"], ["pricing", "Precificação", "Gestão"], ["reports", "Relatórios", "Gestão"], ["team", "Equipe", "Equipe"],
  ["time_clock", "Ponto", "Equipe"], ["investments", "Investimentos", "Principal"], ["onboarding", "Primeiros passos", "Sistema"],
  ["store", "Loja", "Sistema"], ["settings", "Configurações", "Sistema"],
] as const;
export type ModuleId = typeof appModules[number][0];
export type AccessRole = "owner" | "admin" | "reception" | "employee";
export const commonModules = new Set<ModuleId>(["home","assistant","onboarding","settings"]);
export const actions = {create:"Cadastrar",edit:"Editar",delete:"Excluir"} as const;
export type WriteAction = keyof typeof actions;
export const writeActions = Object.keys(actions) as WriteAction[];
export type ModulePermissions = Partial<Record<ModuleId | `${ModuleId}:${WriteAction}`, boolean>>;
export function actionsFor(id: ModuleId): WriteAction[] {
  if(commonModules.has(id) || ["reports","team","store"].includes(id)) return [];
  if(id==="time_clock") return ["create"];
  if(id==="clinical") return ["create","edit"];
  return writeActions;
}
export function canWrite(member: BusinessMember|null,id: ModuleId,action: WriteAction) {
  if(!member?.active) return false;
  if(canManageAccess(member)) return true;
  return member.permissions[id]===true && actionsFor(id).includes(action) &&
    (member.permissions[`${id}:${action}`] ?? !(member.role==="reception" && id==="catalog"));
}
export type BusinessMember = { id: string; photo?: string; userId?: string; businessId: string; name: string; email: string; role: AccessRole; active: boolean; permissions: ModulePermissions };
export const roleLabels: Record<AccessRole, string> = { owner: "Diretor", admin: "Administrador", reception: "Recepcionista", employee: "Dentista" };
export function moduleForView(view: string): ModuleId | undefined {
  if (view === "Detalhe") return "clients";
  return appModules.find(([, label]) => label === view)?.[0];
}
export function defaultPermissions(role: AccessRole): ModulePermissions {
  const allowed = role === "owner" || role === "admin" ? appModules.map(([id]) => id)
    : role === "reception" ? ["agenda", "tasks", "clients", "crm", "support", "catalog", "time_clock"]
    : ["agenda", "clients", "clinical", "support", "catalog", "time_clock"];
  return Object.fromEntries(appModules.map(([id]) => [id, allowed.includes(id)]));
}
export function canAccess(member: BusinessMember | null, view: string): boolean {
  const targetModule = moduleForView(view);
  return !!member?.active && !!targetModule && (canManageAccess(member) || commonModules.has(targetModule) || member.permissions[targetModule] === true);
}
export function canManageAccess(member: BusinessMember | null): boolean {
  return !!member?.active && (member.role === "owner" || member.role === "admin");
}
export function validatePermissions(input: unknown): ModulePermissions {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const values=input as Record<string,unknown>;
  const grants: ModulePermissions={};
  for(const [id] of appModules){
    grants[id]=values[id]===true;
    for(const action of actionsFor(id)){
      const key=`${id}:${action}` as const;
      if(key in values) grants[key]=grants[id] && values[key]===true;
    }
  }
  return grants;
}
