"use client";
import { useEffect, useState } from "react";
import { useStoredData } from "../../lib/operational-data";
import { ClientSelect } from "./ClientsExperience";
import { appStorage, flushStorage } from "../../lib/local-store";
export const journeyStatuses=["Em tratamento","Acompanhamento","Feedback","Aguardando resposta","Sem interesse agora","Não deseja contato"];
type Journey={name:string;status:string;date:string;message:string;completedAt?:string};
const key="gest-contact-journeys";
export const readJourneys=():Record<string,Journey>=>{try{return JSON.parse(appStorage.getItem(key)??"{}");}catch{return {};}};
const legacyJourneyKey = (name: string) => name.trim().toLocaleLowerCase("pt-BR");
type Conversation = { number: number; person: string; createdAt?: string };
export const conversationJourneyKey = (item: Conversation) => `conversation:${item.number}:${item.createdAt ?? ""}`;
export function findConversationJourney(records: Record<string,Journey>, item: Conversation, conversations: Conversation[]) {
 const legacy = legacyJourneyKey(item.person);
 return records[conversationJourneyKey(item)] ??
  (conversations.filter(other=>legacyJourneyKey(other.person)===legacy).length === 1 ? records[legacy] : undefined);
}
export function ContactJourney({conversation,conversations,onChange}:{conversation:Conversation;conversations:Conversation[];onChange:()=>void}){
 const name = conversation.person;
 const journeyKey = conversationJourneyKey(conversation);
 const canUseLegacy = conversations.filter(item=>legacyJourneyKey(item.person)===legacyJourneyKey(name)).length===1;
 const [status,setStatus]=useState("Aguardando resposta"),[date,setDate]=useState(""),[message,setMessage]=useState("");
 useEffect(()=>{const all=readJourneys();const saved=all[journeyKey] ?? (canUseLegacy ? all[legacyJourneyKey(name)] : undefined);setStatus(saved?.status??"Aguardando resposta");setDate(saved?.date??"");setMessage(saved?.message??"");},[journeyKey,name,canUseLegacy]);
 const [saving,setSaving]=useState(false);
 const save=async()=>{
  if(saving)return;
  setSaving(true);
  try {
   const all=readJourneys();
   all[journeyKey]={name,status,date:status==="Não deseja contato"?"":date,message};
   if(canUseLegacy)delete all[legacyJourneyKey(name)];
   appStorage.setItem(key,JSON.stringify(all));
   await flushStorage();
   onChange();
   window.dispatchEvent(new CustomEvent("gest-app-toast",{detail:"Situação e próximo contato salvos no CRM."}));
  } catch (error) {
   if (error instanceof Error && /permission denied/i.test(error.message)) {
    window.dispatchEvent(new Event("gest-access-refresh"));
   }
   window.dispatchEvent(new CustomEvent("gest-app-toast",{detail:error instanceof Error ? error.message : "Não foi possível salvar o acompanhamento."}));
  } finally {
   setSaving(false);
  }
 };
 return <details className="support-contact-journey"><summary>Situação e próximo contato</summary><div className="clinical-form-grid"><ClientSelect label="Situação do cliente" value={status} options={journeyStatuses} onChange={setStatus}/><label className="clinical-field">Próximo contato<input type="date" value={date} disabled={status==="Não deseja contato"} onChange={event=>setDate(event.target.value)}/></label></div><div className="journey-presets">{[1,7,30].map(days=><button className="lab-create-activity" key={days} disabled={status==="Não deseja contato"} onClick={()=>{const day=new Date();day.setDate(day.getDate()+days);setDate(`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`);}}>Em {days} dia{days>1?"s":""}</button>)}</div><label className="clinical-field">Mensagem de retorno<textarea value={message} onChange={event=>setMessage(event.target.value)} rows={2}/></label><button className="lab-create-activity" disabled={saving} onClick={save}>{saving ? "Salvando…" : "Salvar acompanhamento"}</button><small>O retorno fica registrado no CRM. Envio automático depende da integração; nenhum envio é feito nesta prévia.</small></details>;
}
export function CrmContactFollowups(){
 const [journeys]=useStoredData<Record<string,Journey>>(key,{});
 const entries=Object.entries(journeys);
 if(!entries.length)return null;
 return <details className="crm-contact-followups"><summary>Acompanhamento das conversas <span>({entries.length})</span></summary>{entries.map(([key,entry])=><article key={key}><strong>{entry.name}</strong><span>{entry.status}</span><time>{entry.completedAt ? new Date(entry.completedAt).toLocaleString("pt-BR") : entry.date?`Próximo contato: ${new Date(`${entry.date}T12:00:00`).toLocaleDateString("pt-BR")}`:"Sem contato programado"}</time><small>{entry.message}</small></article>)}</details>;
}
