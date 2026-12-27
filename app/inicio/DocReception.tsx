"use client"
import {useEffect,useRef,useState} from "react"
import {Bot,CheckCircle2,MessageCircle,ChevronDown,ArrowUpRight} from "lucide-react"
import {getSupabase} from "../../lib/supabase/client"
import {ClientSelect} from "./ClientSelect"
import {readData} from "../../lib/operational-data"
import {suggestTraining,resolveTraining,advise,doubts,summary,labels,type Advice,type Field} from "../../supabase/functions/doc-reception/training"
import {K,run,stages,tones,toneReply,example} from "../../supabase/functions/doc-reception/engine"

const actions={slots:"Consultar horários",book:"Agendar consultas",confirm:"Confirmar consultas",move:"Remarcar consultas",cancel:"Cancelar consultas",register:"Cadastrar pacientes",prices:"Informar preços autorizados",record:"Registrar atendimentos",crm:"Atualizar CRM",transfer:"Transferir para a equipe"}
const initial={tone:"Natural",automatic:[] as string[],cleared:[] as string[],active:false,hours:2,duration:30,service:"",professional:"",greeting:"",faq:"",prices:"",rules:"",schedule:"",permissions:{} as Record<string,boolean>,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}
type Config=typeof initial
type Draft={state:Record<string,unknown>,values:Record<string,unknown>,messages:string[]}
const blank:Draft={state:{},values:{},messages:[]}
export function DocReception({business,children}:{business:string;children:React.ReactNode}){
 const [cfg,set]=useState(initial),[saved,save]=useState(initial),[mode,show]=useState(""),[message,notice]=useState(""),[loaded,ready]=useState(false),[custom,columns]=useState<string[]>([]),[busy,wait]=useState(false)
 const [history,log]=useState<string[]>([]),[instruction,write]=useState(""),[questions,queue]=useState<Advice[]>([])
 const bottom=useRef<HTMLDivElement>(null)
 useEffect(()=>{const box=bottom.current;if(box)box.scrollTop=box.scrollHeight},[history,mode,busy])
 const [chat,update]=useState(blank),[input,type]=useState("")
 useEffect(()=>{let ok=true;ready(false);void getSupabase()!.rpc("doc_reception_settings",{b:business}).then(({data,error})=>{
 if(!ok)return
 if(error){notice("A configuração da DOC IA requer gestão e plano Pro.");return}
 show("");update(blank);type("");const zone=data?.config?.zone||initial.zone
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:zone}).format(new Date())
 const base={...initial,...data?.config}
 const automatic=data?.config?.automatic??Object.keys(labels).filter(k=>!base[k]&&!base.cleared.includes(k)&&k!=="duration")
 const current=resolveTraining({...base,automatic},facts(today).draft) as Config
 set(current);save(current);columns((data?.stages||[]).filter((x:string)=>!stages.includes(x)));ready(true)
 });return()=>{ok=false}},[business])
 function facts(today:string){
  const catalog=[...readData<string[][]>("gest-catalog-records",[]),...readData<string[][]>("gest-priced-catalog",[])]
  const agenda=readData("gest-agenda-events",[])
  return {catalog,agenda,draft:suggestTraining(readData("gest-business-settings",{}),catalog,agenda,today)}
 }
 function train(){
  show("train");notice("")
  if(history.length)return
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:cfg.zone}).format(new Date())
  const {catalog,agenda,draft}=facts(today)
  const next=resolveTraining(cfg,draft) as Config
  const issues=doubts(next,catalog,agenda,custom,today)
  set(next);queue(issues)
  log([summary(next)+"\n\n"+(issues[0]?.reply||"Não encontrei informações conflitantes. Quer me passar alguma orientação especial?")])
 }
 async function teach(){
  const text=instruction.trim()
  if(!text||busy)return
  write("");wait(true);log(old=>[...old,text])
  let answer=advise(text,cfg,questions[0])
  try{
   const {data}=answer.field||text.endsWith("?")||questions[0]&&/^(pular|depois|não sei)/i.test(text)?{data:null}:await getSupabase()!.functions.invoke("doc-reception/train",{body:{business,text,question:questions[0],context:history.slice(-4).map(x=>x.slice(0,600)),topics:custom}})
   if(data?.reply&&typeof data.reply==="string")answer=data
  }catch{/* O roteiro local continua disponível sem o provedor. */}
  let response=answer.reply
  const k=answer.field,v=answer.value?.trim()
  if(k&&Object.hasOwn(labels,k)&&v){
   let value=v
   if(["faq","prices","rules"].includes(k)){
    const subject=v.split("|")[0].trim().toLowerCase()
    value=[v,...String(cfg[k]).split("\n").filter(line=>line&&line.split("|")[0].trim().toLowerCase()!==subject)].join("\n")
   }
   set({...cfg,[k]:k==="duration"?Number(value):value,automatic:cfg.automatic.filter(x=>x!==k),cleared:cfg.cleared.filter(x=>x!==k)})
  }
  if(questions.length&&(questions[0].ask===k||/^(pular|depois|não sei|agora não)/i.test(text))){
   queue(questions.slice(1))
   if(questions[1])response+="\n\n"+questions[1].reply
  }
  log(old=>[...old,response]);wait(false)
 }
 async function persist(next:Config){
 wait(true);notice("")
 try{
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:next.zone}).format(new Date())
 const draft=facts(today).draft
 const manual={...next}
 for(const key of ["faq","prices"] as const){
  const derived=new Set(draft[key].split("\n"))
  manual[key]=next[key].split("\n").filter(line=>!derived.has(line)).join("\n")
 }
 const {error}=await getSupabase()!.rpc("doc_reception_settings",{b:business,settings:{...manual,...Object.fromEntries(next.automatic.map(k=>[k,""]))}})
 if(error)throw error
 log([]);write("");set(next);save(next);show("");notice("Configuração salva.")
 }catch{notice("Não foi possível salvar. Confira os campos e tente novamente.")}finally{wait(false)}
 }
 function preview(){
 if(!input.trim())return
 const now=new Date(),stamp=now.toISOString()
 // Somente bloqueios, sem copiar pacientes ou detalhes da agenda para o chat.
 const occupied=readData<Record<string,unknown>[]>(K.events,[]).map(({date,startMinutes,durationSlots,repeat,status,responsible})=>({date,startMinutes,durationSlots,repeat,status,responsible}))
 const simulated=(chat.values[K.events] as Record<string,unknown>[]|undefined)?.filter(e=>e.patientId)??[]
 const result=run({cfg,values:{...chat.values,[K.events]:[...occupied,...simulated],"state:CRM:stages":[...stages,...custom]},state:chat.state,now:new Intl.DateTimeFormat('sv-SE',{timeZone:cfg.zone,dateStyle:'short',timeStyle:'short',hour12:false}).format(now).replace(' ','T'),stamp,recipient:'5500000000000',text:input})
 update({state:result.state,values:{...chat.values,...result.changes},messages:[...chat.messages,input,(result.reply||"Atendimento encerrado.")+(result.changes["state:CRM:leads"]?.[0]?.stage?" · CRM · "+result.changes["state:CRM:leads"][0].stage:"")]});type("")
 }
 const button="lab-create-activity"
 const toggle=(label:string,value:boolean,change:()=>void)=><button key={label} className="settings-toggle reception-option" role="switch" aria-checked={value} disabled={busy} type="button" onClick={change}><span><b>{label}</b></span><i className={value?"switch on":"switch"}><em /></i></button>
 return <section className="support-automation-panel doc-reception"><header><i><Bot size={22}/></i><div><small>ATENDENTE VIRTUAL</small><h2>Automação do WhatsApp</h2><p>A DOC IA consulta os cadastros da clínica. Use o treinamento para orientações específicas.</p></div>
 {loaded&&<div className="doc-reception-actions"><button className={button} disabled={busy} onClick={train}>Treinar Atendente Virtual</button><button className={button} disabled={busy} onClick={()=>{show("preview");update(blank);type("")}}>Testar conversa</button></div>}</header>
 {message&&<p role="status" className="workflow-helper">{message}</p>}
 {!loaded&&!message&&<p role="status" className="workflow-helper">Carregando configurações da DOC IA…</p>}
 {loaded&&<section className="client-record-panel message-automation-settings">
 <header><h2><MessageCircle size={18}/>{mode==="review"?"Revisar treinamento":mode==="train"?"Treinar atendente virtual":mode==="preview"?"Testar conversa":"DOC IA"}</h2></header>
 {(!mode||mode==="train")&&<div className="reception-tone">
 <ClientSelect compact label="Tom da atendente" value={cfg.tone} options={tones} onChange={tone=>set({...cfg,tone})}/>
 <div><strong>Exemplo · Agendamento</strong><p className="workflow-helper">{toneReply(example,cfg.tone)}</p></div>
 {!mode&&cfg.tone!==saved.tone&&<button className={button} onClick={()=>show("review")}>Revisar alterações</button>}</div>}
 {!mode&&<>{toggle("Ativar atendente virtual",saved.active,()=>{set({...cfg,active:!saved.active});show("review")})}
 <p className="workflow-helper">Ao ativar, a DOC IA assume a saudação. Sem acesso ao modelo, o atendimento usa as regras salvas e encaminha dúvidas à equipe.</p>
 <details className="support-campaign-card"><summary><span><strong>Permissões e tempo de espera</strong><small>{Object.keys(actions).filter(k=>cfg.permissions[k]!==false).length} de 10 permissões ativas · {cfg.hours} h de espera</small></span><ChevronDown size={16}/></summary>
 <div className="automation-rule-fields">
 <div className="support-campaign-grid">{Object.entries(actions).map(([k,v])=>toggle(v,cfg.permissions[k]!==false,()=>set({...cfg,permissions:{...cfg.permissions,[k]:cfg.permissions[k]===false}})))}</div>
 <div className="doc-reception-actions"><ClientSelect compact label="Encerrar após inatividade" value={cfg.hours+" h"} options={Array.from({length:48},(_,i)=>(i+1)+" h")} onChange={v=>set({...cfg,hours:parseInt(v)})}/>
 <button className={button} onClick={()=>show("review")}>Revisar alterações</button></div></div></details></>}
 {mode==="train"&&<>
 <article className="support-chat reception-chat">
 <div ref={bottom} className="support-chat-history" role="log" aria-label="Conversa de treinamento">
 {history.map((line,i)=><div key={i} className={i%2?"team":"client"}><span>{i%2===0&&<b><Bot size={14}/>DOC IA</b>}{line}</span></div>)}
 {busy&&<div><span>Conferindo sua orientação…</span></div>}
 </div>
 <form className="support-chat-composer" onSubmit={e=>{e.preventDefault();void teach()}}>
 <input className="support-message-draft" aria-label="Orientação para a DOC IA" placeholder="Ex. Aceitamos Pix e cartão" value={instruction} maxLength={700} onChange={e=>write(e.target.value)}/>
 <button className="support-send" aria-label="Enviar orientação" disabled={!instruction.trim()||busy}><ArrowUpRight size={18}/></button>
 </form></article>
 <div className="doc-reception-actions"><button className={button} disabled={busy} onClick={()=>show("review")}>Revisar alterações</button>
 {questions.length>0&&<button className={button} disabled={busy} onClick={()=>{queue(questions.slice(1));log(old=>[...old,"Pular",questions[1]?.reply||"Podemos voltar a isso depois. Como quer que eu atenda?"])}}>Pular dúvida</button>}</div>
 </>}
 {mode==="preview"&&<form className="automation-rule-fields" onSubmit={e=>{e.preventDefault();preview()}}><p className="workflow-helper">A simulação consulta os horários ocupados da agenda. Use dados fictícios. As marcações ficam apenas nesta conversa.</p>
 {chat.messages.map((m,i)=><p key={i}><strong>{i%2?"DOC IA":"Você"} · </strong>{m}</p>)}
 <label className="clinical-field">Mensagem de teste<input value={input} onChange={e=>type(e.target.value)} maxLength={600}/></label>
 <div className="doc-reception-actions"><button className={button}>Simular</button><button type="button" className={button} onClick={()=>show("review")}>Voltar à revisão</button></div></form>}
 {mode==="review"&&<div className="automation-rule-fields"><p className="workflow-helper">Confira as sugestões dos cadastros da clínica antes de salvar. {cfg.active?"A atendente ficará ativa.":"A atendente ficará desativada."}</p>
 {Object.entries(labels).filter(([k])=>k!=="duration"&&cfg[k as Field]).map(([k,q])=><div className="settings-toggle reception-option" key={k}><span><b>{q}</b><small style={{whiteSpace:"pre-wrap"}}>{String(cfg[k as Field]).replaceAll(" | "," — ")}</small></span></div>)}
 <button className={button} onClick={train}>Voltar ao treinamento</button>
 <p className="workflow-helper">Tom {cfg.tone.toLowerCase()} · {cfg.hours} h de espera · {cfg.duration} min por consulta · {cfg.zone}</p>
 <p className="workflow-helper">Permissões ativas · {Object.entries(actions).filter(([k])=>cfg.permissions[k]!==false).map(([,name])=>name).join(", ")||"Nenhuma"}</p>
 <button className={button} disabled={busy} onClick={()=>persist(cfg)}><CheckCircle2 size={15}/>Salvar alterações</button></div>}
 {mode&&<button disabled={busy} className={button} onClick={()=>{set(saved);show("");notice("");log([]);write("");queue([])}}>Cancelar</button>}
 </section>}
 {loaded&&!mode&&!saved.active&&children}</section>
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
