"use client"
import {useEffect,useState} from "react"
import {Bot,CheckCircle2,MessageCircle} from "lucide-react"
import {getSupabase} from "../../lib/supabase/client"
import {useAccess} from "./AccessControl"
import {run,stages} from "../../supabase/functions/doc-reception/engine"

const actions={slots:"Consultar horários",book:"Agendar consultas",confirm:"Confirmar consultas",move:"Remarcar consultas",cancel:"Cancelar consultas",register:"Cadastrar pacientes",prices:"Informar preços autorizados",record:"Registrar atendimentos",crm:"Atualizar CRM",transfer:"Transferir para a equipe"}
const initial={active:false,hours:2,duration:30,service:"Consulta",professional:"",greeting:"Olá! Sou a atendente virtual da clínica. Como posso ajudar?",faq:"",prices:"",rules:"",schedule:"",permissions:{} as Record<string,boolean>,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}
type Config=typeof initial
type Draft={state:Record<string,unknown>,values:Record<string,unknown>,messages:string[]}
const blank:Draft={state:{},values:{},messages:[]}
export function DocReception({business,children}:{business:string;children:React.ReactNode}){
 const [cfg,set]=useState(initial),[saved,save]=useState(initial),[mode,show]=useState(""),[step,go]=useState(0),[message,notice]=useState(""),[loaded,ready]=useState(false),[custom,columns]=useState<string[]>([]),[busy,wait]=useState(false)
 const [chat,update]=useState(blank),[input,type]=useState("")
 useEffect(()=>{let ok=true;ready(false);void getSupabase()!.rpc("doc_reception_settings",{b:business}).then(({data,error})=>{
 if(!ok)return
 if(error){notice("A configuração da DOC IA requer gestão e plano Pro.");return}
 show("");update(blank);type("");const current={...initial,...data?.config}
 set(current);save(current);columns((data?.stages||[]).filter((x:string)=>!stages.includes(x)));ready(true)
 });return()=>{ok=false}},[business])
 const questions=[
 ["greeting","Como devo me apresentar aos pacientes?","Escreva a saudação de boas-vindas."],
 ["faq","Que perguntas devo responder e de que forma?","Uma por linha. Separe o assunto da resposta com |. Exemplo: convênios | Atendemos pelo plano X. Use apenas orientações administrativas."],
 ["prices","Quais preços posso informar?","Uma linha por serviço. Exemplo: limpeza | A limpeza custa R$ 150. Deixe em branco para encaminhar à equipe."],
 ["service","Qual consulta ofereço no agendamento?","Nome do serviço disponível para marcação automática."],
 ["professional","Quem é o responsável por essas consultas?","Use o nome do profissional na agenda."],
 ["schedule","Quais horários posso oferecer?","Uma faixa por linha. Domingo é 0 e sábado é 6. Exemplo de segunda a sexta: 1,2,3,4,5 08:00-12:00. Em branco, encaminho à equipe."],
 ["rules","Quando devo utilizar cada etapa personalizada?",custom.length?"Etapas da clínica: "+custom.join(", ")+". Uma regra por linha. Exemplo: Aguardando pagamento | entrada pendente":"As etapas padrão já são conhecidas. Ao criar outras, volte aqui para ensinar seus critérios."]
 ] as const
 const [key,title,help]=questions[step]
 async function persist(next:Config){
 wait(true);notice("")
 try{const {error}=await getSupabase()!.rpc("doc_reception_settings",{b:business,settings:next})
 if(error)throw error
 set(next);save(next);show("");notice("Configuração salva.")
 }catch{notice("Não foi possível salvar. Confira os campos e tente novamente.")}finally{wait(false)}
 }
 function preview(){
 if(!input.trim())return
 const now=new Date(),stamp=now.toISOString()
 const result=run({cfg,values:{...chat.values,"state:CRM:stages":[...stages,...custom]},state:chat.state,now:new Intl.DateTimeFormat('sv-SE',{timeZone:cfg.zone,dateStyle:'short',timeStyle:'short',hour12:false}).format(now).replace(' ','T'),stamp,recipient:'5500000000000',text:input})
 update({state:result.state,values:{...chat.values,...result.changes},messages:[...chat.messages,input,(result.reply||"Atendimento encerrado.")+(result.changes["state:CRM:leads"]?.[0]?.stage?" · CRM · "+result.changes["state:CRM:leads"][0].stage:"")]});type("")
 }
 const button="lab-create-activity"
 const toggle=(label:string,value:boolean,change:()=>void)=><button key={label} className="settings-toggle" role="switch" aria-checked={value} disabled={busy} type="button" onClick={change}><span><strong>{label}</strong></span><i className={value?"switch on":"switch"}><em /></i></button>
 const missing=custom.filter(x=>!cfg.rules.split("\n").some(r=>r.split("|")[0].trim()===x&&r.split("|")[1]?.trim()))
 return <section className="support-automation-panel doc-reception"><header><i><Bot size={22}/></i><div><small>ATENDENTE VIRTUAL</small><h2>Automação do WhatsApp</h2><p>Prepare a DOC IA para atender os pacientes da clínica.</p></div>
 {loaded&&<div className="doc-reception-actions"><button className={button} onClick={()=>{show("train");go(0);notice("")}}>Treinar Atendente Virtual</button><button className={button} onClick={()=>{show("preview");update(blank);type("")}}>Testar conversa</button></div>}</header>
 {message&&<p role="status" className="workflow-helper">{message}</p>}
 {loaded&&<section className="client-record-panel message-automation-settings">
 <header><h2><MessageCircle size={18}/>DOC IA</h2></header>
 {missing.length>0&&<p className="workflow-helper">Etapas pendentes de treinamento · {missing.join(", ")}</p>}
 {!mode&&<>{toggle("Ativar atendente virtual",saved.active,()=>{set({...cfg,active:!saved.active});show("review")})}
 <p className="workflow-helper">Ao ativar, a DOC IA assume a saudação. Sem acesso ao modelo, o atendimento usa as regras salvas e encaminha dúvidas à equipe.</p>
 <details className="support-campaign-card"><summary>Permissões e tempo de espera</summary>
 <div className="support-campaign-grid">{Object.entries(actions).map(([k,v])=>toggle(v,cfg.permissions[k]!==false,()=>set({...cfg,permissions:{...cfg.permissions,[k]:cfg.permissions[k]===false}})))}</div>
 <label className="clinical-field">Encerrar após quantas horas sem resposta?<input type="number" min="1" max="48" value={cfg.hours} onChange={e=>set({...cfg,hours:+e.target.value})}/></label>
 <button className={button} onClick={()=>show("review")}>Revisar alterações</button></details></>}
 {mode==="train"&&<div className="automation-rule-fields"><small>DOC IA · {step+1} de {questions.length}</small>
 <label className="clinical-field">{title}<textarea rows={4} maxLength={key==="faq"?3000:900} value={cfg[key]} onChange={e=>set({...cfg,[key]:e.target.value})}/></label><p className="workflow-helper">{help}</p>
 {key==="schedule"&&<label className="clinical-field">Duração da consulta em minutos · {cfg.zone}<select value={cfg.duration} onChange={e=>set({...cfg,duration:+e.target.value})}>{[15,30,45,60,90,120].map(n=><option key={n}>{n}</option>)}</select></label>}
 <div className="doc-reception-actions">{step>0&&<button className={button} onClick={()=>go(step-1)}>Voltar</button>}<button className={button} onClick={()=>step===questions.length-1?show("review"):go(step+1)}>{step===questions.length-1?"Revisar":"Continuar"}</button></div></div>}
 {mode==="preview"&&<form className="automation-rule-fields" onSubmit={e=>{e.preventDefault();preview()}}><p className="workflow-helper">Simulação local do roteiro · Use dados fictícios. Sem envio, gravação ou uso de créditos.</p>
 {chat.messages.map((m,i)=><p key={i}><strong>{i%2?"DOC IA":"Você"} · </strong>{m}</p>)}
 <label className="clinical-field">Mensagem de teste<input value={input} onChange={e=>type(e.target.value)} maxLength={600}/></label>
 <div className="doc-reception-actions"><button className={button}>Simular</button><button type="button" className={button} onClick={()=>show("review")}>Voltar à revisão</button></div></form>}
 {mode==="review"&&<div className="automation-rule-fields"><strong>Revisar treinamento · {cfg.active?"Ativar DOC IA":"DOC IA desativada"}</strong>
 {questions.map(([k,q],i)=><button type="button" className="settings-toggle" key={k} onClick={()=>{go(i);show("train")}}><span><strong>{q}</strong><small style={{whiteSpace:"pre-wrap"}}>{cfg[k]||"Não informado"}</small></span>Editar</button>)}
 <p className="workflow-helper">{cfg.hours} h de espera · {cfg.duration} min por consulta · {cfg.zone}</p>
 <p className="workflow-helper">Permissões ativas · {Object.entries(actions).filter(([k])=>cfg.permissions[k]!==false).map(([,name])=>name).join(", ")||"Nenhuma"}</p>
 <button className={button} disabled={busy} onClick={()=>persist(cfg)}><CheckCircle2 size={15}/>Salvar alterações</button></div>}
 {mode&&<button disabled={busy} className={button} onClick={()=>{set(saved);show("");notice("")}}>Cancelar</button>}
 </section>}
 {!saved.active&&children}</section>
}

export function Transfer({business,recipient}:{business:string;recipient:string}){
 const [item,set]=useState<{phone:string,human:boolean}|null>(null)
 const [busy,wait]=useState(false)
 useEffect(()=>{let ok=true;const load=async()=>{const {data}=await getSupabase()!.rpc("doc_reception_control",{b:business,contact:recipient});if(ok)set(data?{phone:recipient,human:data.human}:null)}
 void load();const timer=setInterval(load,10000);return()=>{ok=false;clearInterval(timer)}},[business,recipient])
 if(!item||item.phone!==recipient)return null
 return <button disabled={busy} className="lab-create-activity" onClick={async()=>{wait(true);const {data,error}=await getSupabase()!.rpc("doc_reception_control",{b:business,contact:recipient,take_over:!item.human});wait(false);if(!error&&data)set({phone:recipient,human:data.human})}}>{item.human?"Devolver à DOC IA":"Assumir conversa"}</button>
}
export function useReceptionAlerts(b?:string){
 const [list,set]=useState<{id:string;title:string;due:string}[]>([])
 useEffect(()=>{set([]);if(!b)return;let ok=true;const load=async()=>{const {data}=await getSupabase()!.rpc("doc_reception_alerts",{b});if(ok&&Array.isArray(data))set(data)}
 void load();const timer=setInterval(load,60000);return()=>{ok=false;clearInterval(timer)}},[b])
 return list
}
