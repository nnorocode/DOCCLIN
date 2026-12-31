"use client";
import {LimitRings} from "./LimitsPreview";
import LimitAlerts from "./LimitAlerts";
import { plans as catalog } from "../../lib/plans";
import { CheckCircle2, Crown, Settings } from "lucide-react";

/** Comparison preview only: choosing a card never changes billing or the subscription. */
export default function SettingsPlans({ currentPlan, onCompare }: {
  currentPlan: string | null;
  onCompare?: () => void;
}) {
  const plans = [...catalog.map(({ name, description, limits, price }): { name: string; label: string; description: string; features: string[] } => ({ name, label: price, description, features: [...limits] }))];
  if (currentPlan === "Consultoria" && !plans.some(plan => plan.name === currentPlan)) {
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
        <div><small>USO DO PLANO</small><h2><Settings size={18} />Saldo disponível</h2></div>
      </header>
      <div id="plan-limits"><LimitRings prefix="plan"/></div>
    </article>
    {currentPlan==="Pro"&&<LimitAlerts/>}
  </section>;
}
