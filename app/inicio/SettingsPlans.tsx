"use client";
import LimitAlerts from "./LimitAlerts";
import { CheckCircle2, Crown, Settings } from "lucide-react";

/** Comparison preview only: choosing a card never changes billing or the subscription. */
export default function SettingsPlans({ usage, currentPlan, onCompare }: {
  usage: { users: number; clients: number; catalog: number };
  currentPlan: string | null;
  onCompare?: () => void;
}) {
  const plans = [
    { name: "Essencial", label: "Opção de entrada", description: "Para começar a organizar uma operação individual.", features: ["Cadastros e rotina de atendimento", "Organização de clientes", "Controle operacional básico"] },
    { name: "Standard", label: "Opção intermediária", description: "Ideal para empresas em crescimento, com recursos completos para gestão.", features: ["Até 2 usuários", "Até 500 clientes", "Até 500 produtos ou serviços", "Relatórios avançados", "Suporte por e-mail"] },
    { name: "Pro", label: "Opção superior", description: "Para ampliar a operação com automações e integrações.", features: ["Até 10 usuários e 5.000 clientes", "Até 2.000 produtos ou serviços", "5 GB de arquivos", "Automações operacionais", "Integrações externas"] },
  ];
  if ((currentPlan === "Plus" || currentPlan === "Consultoria") && !plans.some(plan => plan.name === currentPlan)) {
    plans.push({ name: currentPlan, label: "", description: "Plano vinculado à sua empresa.", features: [] });
  }
  return <section className="settings-plans">
    <div className="settings-plan-comparison" aria-label="Comparação de planos">
      {plans.map(plan => {
        const current = plan.name === currentPlan;
        return <article key={plan.name} className={`v2-card settings-section-card settings-plan-option${current ? " is-current" : ""}`} aria-label={`${plan.name}${current ? ", plano atual" : ""}`}>
        <header><span className="settings-plan-badge">{current ? "Plano atual" : plan.label}</span><h2><Crown size={19} />{plan.name}</h2></header>
        <p>{plan.description}</p>
        <ul>{plan.features.map(item => <li key={item}><CheckCircle2 size={15} /><span>{item}</span></li>)}</ul>
        <footer><button type="button" className="lab-create-activity" onClick={onCompare}>{current ? "Ver planos e upgrade" : "Consultar condições"}</button></footer>
      </article>;
      })}
    </div>
    <article className="v2-card settings-section-card settings-plan-usage">
      <header className="settings-section-head">
        <div><small>USO DO PLANO</small><h2><Settings size={18} />Capacidade atual</h2></div>
      </header>
      <div className="settings-usage">
        <span>Usuários <b>{usage.users.toLocaleString("pt-BR")}</b></span>
        <span>Clientes <b>{usage.clients.toLocaleString("pt-BR")}</b></span>
        <span>Catálogo <b>{usage.catalog.toLocaleString("pt-BR")}</b></span>
      </div>
    </article>
    {currentPlan==="Pro"&&<LimitAlerts/>}
  </section>;
}
