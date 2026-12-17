"use client";
import { readData, useStoredData } from "../../lib/operational-data";
import { isRemoteStorage } from "../../lib/local-store";
import {ClinicReminderActions,ClinicTemplateCatalog} from "./ClinicWhatsApp";
import { ClientSelect } from "./ClientSelect";
import { MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import { additionalMessageRuleTiming, legacyMessageAutomationKey, messageAutomationKey, readyMessageTemplatesKey, resolveMessageRules, type MessageRule } from "../../lib/message-automations";
export default function MessageAutomationSettings({ readyMessages }: { readyMessages?: ReactNode } = {}){
 const remote = isRemoteStorage();
 const [storedRules,setStoredRules]=useStoredData<MessageRule[] | null>(remote ? messageAutomationKey : legacyMessageAutomationKey,null);
 const legacyRules = remote && storedRules === null ? readData<MessageRule[] | null>(legacyMessageAutomationKey, null) : null;
 const [previousTemplates]=useStoredData<unknown>(readyMessageTemplatesKey,null);
 const rules=resolveMessageRules(storedRules,previousTemplates);
 const update=(id:string,patch:Partial<MessageRule>)=>setStoredRules(current=>resolveMessageRules(current,previousTemplates).map(rule=>rule.id===id?{...rule,...patch}:rule));
 const renderRule=(rule:MessageRule)=>{
   const timing=additionalMessageRuleTiming[rule.id as keyof typeof additionalMessageRuleTiming];
   const configuredOnly=rule.id!=="confirmation";
   return <details className="support-campaign-card" key={rule.id}>
     <summary><span><strong>{rule.title}</strong><small>{rule.days} dia{rule.days===1?"":"s"} · {timing?.direction??(rule.id==="aftercare"||rule.id==="reservation"?"após":"antes")}</small></span><i className={rule.enabled?"on":""}>{rule.enabled?(configuredOnly?"Configurada":"Habilitada"):"Pausada"}</i></summary>
     <div className="automation-rule-fields">
       <div className="automation-rule-heading"><span>Habilitar regra</span><button type="button" className={rule.enabled?"switch on":"switch"} role="switch" aria-checked={rule.enabled} aria-label={`Habilitar ${rule.title}`} onClick={()=>update(rule.id,{enabled:!rule.enabled})}><i/></button></div>
       <ClientSelect label={timing?.label??(rule.id==="aftercare"?"Dias após o atendimento":rule.id==="birthday"?"Dias antes do aniversário":rule.id==="reservation"?"Dias após a pré-reserva":"Dias antes da consulta / retorno")} value={String(rule.days)} options={[...new Set([0,1,2,3,5,7,10,15,30,60,90,120,365,rule.days])].sort((a,b)=>a-b).map(String)} onChange={value=>update(rule.id,{days:Number(value)})}/>
       <label className="clinical-field">Mensagem<textarea rows={4} value={rule.text} onChange={e=>update(rule.id,{text:e.target.value})}/></label>
       {rule.id==="confirmation" && <ClinicReminderActions text={rule.text}/> }
       {configuredOnly&&<small className="workflow-helper">Envio automático ainda indisponível para esta regra.</small>}
       <small className="workflow-helper">{remote ? "Configuração compartilhada com a empresa." : "Configuração desta demonstração."}</small>
     </div>
   </details>;
 };
 const isAdditional=(rule:MessageRule)=>Object.hasOwn(additionalMessageRuleTiming,rule.id);
 return <><ClinicTemplateCatalog/><section className="client-record-panel message-automation-settings"><header><h2><MessageCircle size={18}/>Automações de mensagens</h2></header>
   <p className="workflow-helper">O envio automático pelo WhatsApp está disponível para Confirmação de consulta. Nas demais regras, você pode preparar o texto e o prazo.</p>
   {Array.isArray(legacyRules) && legacyRules.length > 0 && <button type="button" className="lab-create-activity" onClick={()=>setStoredRules(resolveMessageRules(legacyRules,previousTemplates))}>Importar regras deste navegador para a empresa</button>}
   <div className="support-campaign-grid">{rules.filter(rule=>!isAdditional(rule)).map(renderRule)}</div>
   <div className="support-campaign-grid">{rules.filter(isAdditional).map(renderRule)}</div>
   {readyMessages&&<div className="support-campaign-grid">{readyMessages}</div>}
   <small className="workflow-helper">Variáveis: {'{nome}'}, {'{data}'} e {'{hora}'}. Respeite as preferências de contato do paciente.</small>
 </section></>;
}
