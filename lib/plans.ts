/** Planos mostrados no site e na Loja. Os limites são os que o banco aplica em private.clinic_caps. */
export const plans = [
  { id: "standard", name: "Standard", price: "R$ 79/mês", description: "Para quem atende sozinho ou com uma pessoa na recepção.", limits: ["Até 2 usuários", "500 pacientes", "500 produtos ou serviços", "500 MB de arquivos"] },
  { id: "plus", name: "Plus", price: "R$ 149/mês", description: "Para clínicas com equipe e mais pacientes.", limits: ["Até 5 usuários", "2.000 pacientes", "2.000 produtos ou serviços"] },
  { id: "pro", name: "Pro", price: "R$ 249/mês", description: "Para clínicas com vários profissionais.", limits: ["Até 10 usuários", "5.000 pacientes", "2.000 produtos ou serviços", "5 GB de arquivos", "Secretária virtual DOC IA, depois de ativada"] },
] as const;
export const pricesNotice = "Valores previstos. O DOCCLIN não faz cobranças pelo site: valor e condições são confirmados com você antes de qualquer contratação.";
