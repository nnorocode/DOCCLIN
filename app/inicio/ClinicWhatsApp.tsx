"use client";

import {useEffect,useRef,useState} from "react";
import {ArrowUpRight,MessageCircle,Search} from "lucide-react";
import {getSupabase,supabaseConfigured} from "../../lib/supabase/client";
import {flushStorage} from "../../lib/local-store";
import {useAccess} from "./AccessControl";
import {ClientSelect} from "./ClientSelect";

type Signup={appId:string;configId:string;version:string};
type Status={phone:string|null;simulated:boolean;template:string|null;signup:Signup|null};
type Registration={status:string;registrationAccepted?:boolean};
type ConversationStatus={phone:string|null;connected:boolean|null;replyMode:"live"|"simulation"|"disabled"};
type Thread={recipient:string;contact_name:string;body:string;occurred_at:string};
type ApprovedTemplate={name:string;title?:string;language:string;body:string;variables:string[]};
type Message={id:string;body:string;direction:"inbound"|"outbound";status:string;occurred_at:string};
type MetaSdk={init:(options:object)=>void;login:(callback:(result:{authResponse?:{code?:string}})=>void,options:object)=>void};
type MetaWindow=Window&{FB?:MetaSdk};
const isManager=(role?:string)=>role==="owner"||role==="admin";
const statuses:Record<string,string>={received:"Recebida",processing:"Aguardando confirmação",accepted:"Aceita",sent:"Enviada",delivered:"Entregue",read:"Lida",failed:"Falhou",simulated:"Simulada · sem envio"};

async function whatsapp<T>(business:string,action:string,fields:Record<string,unknown>={}):Promise<T>{
  const db=getSupabase();
  if(!db)throw new Error("Integração indisponível.");
  const {data,error}=await db.functions.invoke("clinic-whatsapp",{body:{business,action,...fields}});
  if(error) {
    const detail=await error.context?.json?.().catch(()=>null);
    throw new Error(detail?.error??"Não foi possível acessar a integração de WhatsApp.");
  }
  return data;
}

let sdkLoad:Promise<MetaSdk>|undefined;
function loadMetaSdk(){
  const meta=window as MetaWindow;
  if(meta.FB)return Promise.resolve(meta.FB);
  sdkLoad??=new Promise<MetaSdk>((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://connect.facebook.net/pt_BR/sdk.js";
    script.async=true;
    const timer=window.setTimeout(()=>script.onerror?.(new Event("error")),10000);
    script.onload=()=>{
      window.clearTimeout(timer);
      if(meta.FB)resolve(meta.FB);else{script.remove();sdkLoad=undefined;reject(new Error("A Meta não carregou."));}
    };
    script.onerror=()=>{window.clearTimeout(timer);script.remove();sdkLoad=undefined;reject(new Error("A Meta não carregou."));};
    document.head.appendChild(script);
  });
  return sdkLoad;
}

export function ClinicWhatsAppSettings(){
  const member=useAccess().member;
  return member&&supabaseConfigured&&isManager(member.role)?<Integration key={member.businessId+":"+member.userId} business={member.businessId}/>:null;
}

function Integration({business}:{business:string}){
  const [status,setStatus]=useState<Status|null>(null);
  const [sdk,setSdk]=useState<MetaSdk|null>(null);
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [registration,setRegistration]=useState<Registration|null>(null);
  const registrationBusy=useRef(false);
  const listener=useRef<(()=>void)|null>(null);
  useEffect(()=>{
    let active=true;
    void whatsapp<Status>(business,"status").then(result=>{
      if(!active)return;
      setStatus(result);
      if(process.env.NEXT_PUBLIC_CLINIC_WHATSAPP_SIGNUP==="true"&&result.signup&&!result.phone) void loadMetaSdk().then(client=>{if(active)setSdk(client);}).catch(error=>{if(active)setNote(error.message);});
    }).catch(error=>{if(active)setNote(error.message);});
    return ()=>{active=false;listener.current?.();};
  },[business]);

  const checkRegistration=async (form?:HTMLFormElement)=>{
    if(!status?.phone||registrationBusy.current)return;
    registrationBusy.current=true;
    setBusy(true);setNote("");
    const pin=form ? new FormData(form).get("registrationPin") : null;
    form?.reset();
    try{
      const result=await whatsapp<Registration>(business,form?"register":"registration-status",form?{pin}:{});
      setRegistration(result);
      if(result.registrationAccepted&&result.status!=="CONNECTED")setNote("A Meta aceitou o registro. Atualize o status para confirmar a conexão.");
    }catch(error){setNote((error as Error).message);}
    finally{registrationBusy.current=false;setBusy(false);}
  };

  useEffect(()=>{
    if(!status?.phone)return;
    let active=true;
    void whatsapp<Registration>(business,"registration-status").then(result=>{if(active)setRegistration(result);}).catch(()=>{if(active)setNote("Não foi possível consultar o status na Meta. Use Atualizar status.");});
    return ()=>{active=false;};
  },[business,status?.phone]);

  const connect=()=>{
    if(!sdk||!status?.signup||busy)return;
    const config=status.signup;
    let code="",accountId="",phoneId="",finished=false;
    const cleanup=()=>{window.clearTimeout(timeout);window.removeEventListener("message",receive);listener.current=null;};
    const complete=()=>{
      if(finished||!code||!accountId||!phoneId)return;
      finished=true;
      cleanup();
      void whatsapp(business,"connect",{code,accountId,phoneId}).then(()=>whatsapp<Status>(business,"status")).then(setStatus).catch(error=>setNote(error.message)).finally(()=>setBusy(false));
    };
    const receive=(event:MessageEvent)=>{
      if(!["https://www.facebook.com","https://web.facebook.com"].includes(event.origin))return;
      let payload;
      try{payload=typeof event.data==="string"?JSON.parse(event.data):event.data;}catch{return;}
      if(payload?.type!=="WA_EMBEDDED_SIGNUP")return;
      if(payload.event==="FINISH"||payload.event==="FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING"){
        accountId=payload.data?.waba_id??"";
        phoneId=payload.data?.phone_number_id??"";
        complete();
      }
      if(payload.event==="CANCEL"||payload.event==="ERROR"){finished=true;cleanup();setBusy(false);setNote("A Meta ainda não concluiu a conexão.");}
    };
    const timeout=window.setTimeout(()=>{finished=true;cleanup();setBusy(false);setNote("A conexão expirou. Abra a Meta para tentar novamente.");},180000);
    listener.current=()=>{finished=true;cleanup();};
    setBusy(true);setNote("");
    window.addEventListener("message",receive);
    try {
      sdk.init({appId:config.appId,version:config.version,cookie:false,xfbml:false});
      sdk.login(result=>{
        if(finished)return;
        code=result.authResponse?.code??"";
        if(!code){finished=true;cleanup();setBusy(false);setNote("A Meta não autorizou a conexão.");return;}
        complete();
      },{config_id:config.configId,response_type:"code",override_default_response_type:true,extras:{setup:{},sessionInfoVersion:"3"}});
    } catch {finished=true;cleanup();setBusy(false);setNote("Não foi possível abrir a conexão da Meta.");}
  };

  const disconnect=async()=>{
    if(!window.confirm("Desvincular este número das conversas e dos lembretes da clínica?"))return;
    setBusy(true);setNote("");
    try {await whatsapp(business,"unlink");window.location.reload();}
    catch(error){setNote((error as Error).message);setBusy(false);}
  };

  return <section className="client-record-panel">
    <header><h2><MessageCircle size={18}/>WhatsApp da clínica</h2></header>
    <p className="workflow-helper">Para usar as conversas e os lembretes no DocClin, a clínica precisa vincular seu número a uma conta na Plataforma WhatsApp Business da Meta. Os pacientes podem usar o WhatsApp comum.</p>
    <p>{status?.phone ? status.phone+(status.simulated?" · Modo de teste, sem envio":"") : status?.signup && process.env.NEXT_PUBLIC_CLINIC_WHATSAPP_SIGNUP==="true" ? "Vincule o número usado pela clínica para atender pacientes." : status ? "A conexão aguarda configuração da Meta." : "Consultando a conexão…"}</p>
    {status?.phone?<button type="button" className="lab-create-activity" onClick={disconnect} disabled={busy}>Desconectar WhatsApp</button>:<button type="button" className="lab-create-activity" onClick={connect} disabled={!sdk||busy}>Conectar WhatsApp</button>}
    {status?.phone&&<div>
      <p role="status">{registration?.status==="CONNECTED"?"Conectado na Meta":registration?.status==="PENDING"||registration?.status==="UNREGISTERED"?"Registro pendente na Meta":registration?"Status na Meta: "+registration.status:"Status na Meta aguardando consulta"}</p>
      <button type="button" className="lab-create-activity" onClick={()=>void checkRegistration()} disabled={busy}>Atualizar status</button>
      {(registration?.status==="PENDING"||registration?.status==="UNREGISTERED")&&<form autoComplete="off" onSubmit={event=>{event.preventDefault();void checkRegistration(event.currentTarget);}}>
        <label className="clinical-field">PIN de seis dígitos da verificação em duas etapas
          <input name="registrationPin" type="password" inputMode="numeric" autoComplete="off" minLength={6} maxLength={6} pattern="[0-9]{6}" required disabled={busy}/>
        </label>
        <button type="submit" className="lab-create-activity" disabled={busy}>Registrar número na Meta</button>
      </form>}
    </div>}
    {note&&<p role="status">{note}</p>}
  </section>;
}

export function ClinicWhatsAppInbox(){
  const member=useAccess().member;
  return member&&supabaseConfigured?<Inbox key={member.businessId+":"+member.userId} business={member.businessId}/>:null;
}

function Inbox({business}:{business:string}){
  const [status,setStatus]=useState<ConversationStatus|null>(null);
  const [threads,setThreads]=useState<Thread[]>([]);
  const [messages,setMessages]=useState<Message[]>([]);
  const [chosenRecipient,select]=useState("");
  const [starting,setStarting]=useState(false);
  const [phone,setPhone]=useState("");
  const recipient=starting?phone.replace(/\D/g,""):threads.some(thread=>thread.recipient===chosenRecipient)?chosenRecipient:threads[0]?.recipient??"";
  const [replyWindow,setReplyWindow]=useState<{recipient:string;open:boolean}|null>(null);
  const windowOpen=starting?false:replyWindow?.recipient===recipient?replyWindow.open:null;
  const [models,setModels]=useState<ApprovedTemplate[]|null>(null);
  const [modelError,setModelError]=useState(false);
  const [modelIndex,setModelIndex]=useState("");
  const [values,setValues]=useState<string[]>([]);
  const [consent,setConsent]=useState(false);
  const model=modelIndex===""?undefined:models?.[Number(modelIndex)];
  const [search,setSearch]=useState("");
  const [draft,setDraft]=useState("");
  const [error,setError]=useState("");
  const [revision,refresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const pending=useRef<{key:string;recipient:string;text:string}|null>(null);

  useEffect(()=>{
    let active=true,loading=false;
    const fetchThreads=async()=>{
      if(loading)return;
      loading=true;
      try {
        const connection=await whatsapp<ConversationStatus>(business,"conversation-status");
        if(!active)return;
        setStatus(connection);
        if(!connection.phone){setThreads([]);setMessages([]);return;}
        const data=await whatsapp<{threads:Thread[]}>(business,"threads");
        if(active)setThreads(data.threads);
      } catch {if(active){setStatus(null);setThreads([]);setMessages([]);setError("Não foi possível carregar as conversas.");}}
      finally{loading=false;}
    };
    void fetchThreads();
    const timer=window.setInterval(fetchThreads,10000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[business,revision]);

  useEffect(()=>{
    if(starting||!recipient||!status?.phone)return;
    let active=true,loading=false;
    const fetchHistory=async()=>{
      if(loading)return;
      loading=true;
      try {
        const data=await whatsapp<{messages:Message[];windowOpen:boolean}>(business,"history",{recipient});
        if(active){setMessages(data.messages);setReplyWindow({recipient,open:data.windowOpen});}
      } catch {if(active){setMessages([]);setError("Não foi possível carregar o histórico.");}}
      finally{loading=false;}
    };
    void fetchHistory();
    const timer=window.setInterval(fetchHistory,10000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[business,recipient,status?.phone,revision,starting]);

  const replyMode=status?.replyMode;
  useEffect(()=>{
    if(windowOpen!==false||(!starting&&!recipient)||!replyMode||replyMode==="disabled")return;
    let active=true;
    void whatsapp<{templates:ApprovedTemplate[]}>(business,"reply-templates",{recipient}).then(result=>{
      if(active){setModels(result.templates);setModelError(false);}
    }).catch(()=>{if(active)setModelError(true);});
    return ()=>{active=false;};
  },[business,starting,windowOpen,replyMode]);

  const send=async(event:React.FormEvent)=>{
    event.preventDefault();
    const text=draft.trim();
    const useTemplate=windowOpen===false;
    if(!recipient||busy||!status?.phone||status.replyMode==="disabled"||windowOpen===null)return;
    if(useTemplate?(!model||model.variables.some((_,index)=>!values[index]?.trim())||(status.replyMode==="live"&&!consent)):!text)return;
    const payload=useTemplate&&model?{name:model.name,language:model.language,values,consent}:{text};
    const identity=JSON.stringify(payload);
    setBusy(true);setError("");
    if(pending.current?.text!==identity||pending.current?.recipient!==recipient)pending.current={key:crypto.randomUUID(),recipient,text:identity};
    try {
      const data=await whatsapp<{status:string}>(business,useTemplate?"reply-template":"reply",{recipient,...payload,start:starting,mode:status.replyMode,requestId:pending.current.key});
      if(data.status==="failed"||data.status==="processing")setError(statuses[data.status]);
      pending.current=null;setDraft("");setModelIndex("");setValues([]);setConsent(false);
      if(starting&&["accepted","simulated","duplicate"].includes(data.status)){select(recipient);setStarting(false);setPhone("");}
    } catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);refresh(value=>value+1);}
  };
  const selected=starting?null:threads.find(thread=>thread.recipient===recipient);
  return <>
    {!status?.phone?<p role="status">{error||(status?"Você não pode enviar mensagens porque o WhatsApp da clínica está desconectado. Vá a Configurações → Integrações → WhatsApp da clínica.":"Consultando a integração…")}</p>:
    <>
    {status.replyMode==="disabled"&&<p role="status" className="workflow-helper">{status.connected===false?"Você não pode enviar mensagens porque o WhatsApp da clínica está desconectado.":status.connected===null?"Não foi possível confirmar a conexão com a Meta.":"O envio pelo WhatsApp da clínica está indisponível."} Confira Configurações → Integrações → WhatsApp da clínica.</p>}
    <div className="support-inbox-shell">
      <aside className="support-contact-list">
        <header><div className="lab-search-form client-local-search"><Search size={17} aria-hidden="true"/><input aria-label="Buscar conversa" placeholder="Buscar conversa..." value={search} onChange={event=>setSearch(event.target.value)}/></div><span>{threads.length} conversas</span>
          {status.replyMode!=="disabled"&&<button type="button" className="lab-create-activity" disabled={busy} onClick={()=>{setStarting(!starting);setPhone("");setModelIndex("");setValues([]);setConsent(false);setError("");}}>{starting?"Cancelar nova conversa":"Nova conversa"}</button>}
        </header>
        <div>{threads.filter(thread=>(thread.contact_name+" "+thread.recipient).toLowerCase().includes(search.toLowerCase())).map(thread=><button key={thread.recipient} type="button" disabled={busy} className={!starting&&thread.recipient===recipient?"active":""} onClick={()=>{if(!starting&&thread.recipient===recipient)return;setStarting(false);setMessages([]);setReplyWindow(null);select(thread.recipient);setDraft("");setModelIndex("");setValues([]);setConsent(false);setError("");}}><i>{thread.contact_name.slice(0,2)||"WA"}</i><span><strong>{thread.contact_name||"+"+thread.recipient}</strong><small>{thread.body}</small></span></button>)}</div>
      </aside>
      {selected||starting?<article className="support-chat">
        <header><strong>{starting?"Nova conversa":selected?.contact_name||"+"+recipient}</strong><small>{status.replyMode==="simulation"?"Teste · sem envio real":"WhatsApp da clínica"}</small></header>
        {!starting&&<div className="support-chat-history">{messages.map(message=><div key={message.id} className={message.direction==="inbound"?"client":"team"}><span>{message.body}<time>{new Date(message.occurred_at).toLocaleString("pt-BR")} · {statuses[message.status]}</time></span></div>)}</div>}
        {status.replyMode!=="disabled"&&windowOpen===true&&<form className="support-chat-composer" onSubmit={send}>
          <textarea className="support-message-draft" aria-label="Resposta" placeholder="Digite sua resposta…" rows={1}
            maxLength={4096} value={draft} onChange={event=>setDraft(event.target.value)}/>
          <button type="submit" className="support-send" disabled={busy||!draft.trim()}>
            <ArrowUpRight size={17} aria-hidden="true"/>
            {status.replyMode==="simulation"?"Simular resposta":"Responder"}
          </button>
        </form>}
        {status.replyMode!=="disabled"&&windowOpen===false&&<form className="support-chat-composer support-template-composer" onSubmit={send}>
          <p className="workflow-helper">{starting?"Escolha um modelo para iniciar o contato.":"Escolha um modelo para retomar o contato."} A janela de 24 horas abre quando o paciente envia uma mensagem.</p>
          {starting&&<label className="clinical-field">Telefone com código do país<input type="tel" required maxLength={24} value={phone} placeholder="+55 11 99999-9999" onChange={event=>setPhone(event.target.value)}/></label>}
          {modelError?<p role="status" className="workflow-helper">Não foi possível consultar os modelos.</p>:models?.length===0?<p role="status" className="workflow-helper">{status.replyMode==="simulation"?"Cadastre um modelo de teste em Mensagens automáticas.":"Nenhum modelo de texto aprovado está disponível nesta conta."}</p>:models?<label className="clinical-field">{status.replyMode==="simulation"?"Modelo de teste":"Modelo aprovado pela Meta"}
            <select value={modelIndex} onChange={event=>{setModelIndex(event.target.value);setValues([]);setConsent(false);}}>
              <option value="">Selecione um modelo</option>
              {models.map((item,index)=><option key={item.name+":"+item.language} value={index}>{item.title??item.name} · {item.language}</option>)}
            </select>
          </label>:<p role="status" className="workflow-helper">Consultando modelos aprovados…</p>}
          {model&&<>
            {model.variables.map((key,index)=><label key={key} className="clinical-field">Campo {key}<input required maxLength={300} value={values[index]??""}
              onChange={event=>setValues(current=>Array.from({length:model.variables.length},(_,i)=>i===index?event.target.value:current[i]??""))}/></label>)}
            <p className="workflow-helper">{model.body.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g,(placeholder,key)=>values[model.variables.indexOf(key)]?.trim()||placeholder)}</p>
            {status.replyMode==="live"&&<label className="workflow-helper"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/> O destinatário autorizou o contato pelo WhatsApp.</label>}
            <button type="submit" className="support-send" disabled={busy||(starting&&!/^\+?[1-9]\d{7,14}$/.test((phone.startsWith("+")?"+":"")+recipient))||model.variables.some((_,index)=>!values[index]?.trim())||(status.replyMode==="live"&&!consent)}>
              <ArrowUpRight size={17} aria-hidden="true"/>{status.replyMode==="simulation"?"Simular modelo":"Enviar modelo"}
            </button>
          </>}
        </form>}
      </article>:<p>{threads.length?"Selecione uma conversa.":"Nenhuma conversa recebida."}</p>}
    </div></>}
    {status?.phone&&error&&<p role="status">{error}</p>}
  </>;
}

const customTriggers=[
  {id:"reservation",label:"Pré-reserva criada",direction:"após"},
  {id:"confirmation",label:"Consulta a confirmar",direction:"antes"},
  {id:"appointmentConfirmed",label:"Consulta confirmada",direction:"após"},
  {id:"aftercare",label:"Atendimento concluído",direction:"após"},
  {id:"return",label:"Retorno marcado no atendimento",direction:"antes"},
  {id:"birthday",label:"Aniversário do paciente",direction:"antes"},
  {id:"billingDue",label:"Vencimento de parcela a receber",direction:"antes"},
];
type CustomAutomation={id:string;title:string;trigger_kind:string;days:number;template_name:string;enabled:boolean};
type AutomationCatalog={rules:CustomAutomation[];templates:{name:string;title:string;triggers:string[]}[];simulated:boolean};

export function ClinicCustomAutomations(){
  const member=useAccess().member;
  return member&&supabaseConfigured&&isManager(member.role)?<CustomAutomations key={member.businessId+":"+member.userId} business={member.businessId}/>:null;
}

function CustomAutomations({business}:{business:string}){
  const [catalog,setCatalog]=useState<AutomationCatalog|null>(null);
  const [draft,setDraft]=useState({title:"",trigger:"appointmentConfirmed",days:0,template:""});
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const trigger=customTriggers.find(item=>item.id===draft.trigger)!;
  const models=catalog?.templates.filter(model=>model.triggers.includes(draft.trigger))??[];
  const options=models.map((model,index)=>model.title+(models.some((other,i)=>i!==index&&other.title===model.title)?" · "+model.name.slice(-8):""));
  const selected=models.findIndex(model=>model.name===draft.template);
  const load=async()=>{
    setBusy(true);setNotice("");
    try{setCatalog(await whatsapp<AutomationCatalog>(business,"custom-list"));setOpen(true);}
    catch(error){setNotice((error as Error).message);}
    finally{setBusy(false);}
  };
  useEffect(()=>{
    let active=true;
    void whatsapp<AutomationCatalog>(business,"custom-list").then(result=>{if(active)setCatalog(result);}).catch(()=>{});
    return()=>{active=false;};
  },[business]);
  const action=async(name:string,fields:Record<string,unknown>)=>{
    setBusy(true);setNotice("");
    try{
      const result=await whatsapp<{rule?:CustomAutomation;count?:number}>(business,name,fields);
      const rule=result.rule;
      if(rule)setCatalog(current=>current&&({...current,rules:name==="custom-save"?[...current.rules,rule]:current.rules.map(item=>item.id===rule.id?rule:item)}));
      if(name==="custom-save"){
        setOpen(false);setDraft({title:"",trigger:"appointmentConfirmed",days:0,template:""});setNotice("Automação salva como pausada.");
      }
      if(name==="custom-preview")setNotice((result.count??0)+" envio(s) simulado(s).");
    }catch(error){setNotice((error as Error).message);}
    finally{setBusy(false);}
  };
  return <>
    {!open&&<div><button type="button" className="lab-create-activity" disabled={busy} onClick={()=>void load()}>Nova automação</button></div>}
    {open&&<form className="support-campaign-card automation-rule-fields" onSubmit={event=>{event.preventDefault();void action("custom-save",draft);}}>
      <label className="clinical-field">Nome da automação<input required minLength={3} maxLength={80} value={draft.title} onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
      <ClientSelect label="Gatilho" labelTrigger value={trigger.label} options={customTriggers.map(item=>item.label)} onChange={label=>setDraft({...draft,trigger:customTriggers.find(item=>item.label===label)!.id,template:""})}/>
      <label className="clinical-field">Prazo em dias {trigger.direction} do evento<input required type="number" min={0} max={365} step={1} value={draft.days} onChange={event=>setDraft({...draft,days:event.target.value===""?0:Number(event.target.value)})}/></label>
      <ClientSelect label={catalog?.simulated?"Modelo de teste":"Modelo aprovado pela Meta"} labelTrigger value={options[selected]??"Selecione um modelo"} options={options} onChange={value=>setDraft({...draft,template:models[options.indexOf(value)].name})}/>
      {!models.length&&<small className="workflow-helper">{catalog?.simulated?"Prepare um modelo compatível em Modelos do WhatsApp.":"Aprove um modelo compatível em Modelos do WhatsApp e atualize o status."}</small>}
      <div className="clinic-template-actions">
        <button type="submit" className="lab-create-activity" disabled={busy||selected<0}>Salvar automação</button>
        <button type="button" className="lab-create-activity" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button>
      </div>
    </form>}
    {!!catalog?.rules.length&&<div className="support-campaign-grid message-automation-rules">{catalog.rules.map(rule=>{
      const event=customTriggers.find(item=>item.id===rule.trigger_kind);
      const model=catalog.templates.find(item=>item.name===rule.template_name);
      return <details className="support-campaign-card" key={rule.id}>
        <summary><span><strong>{rule.title}</strong><small>{event?.label} · {rule.days} dia(s) {event?.direction}</small></span><i className={rule.enabled?"on":""}>{rule.enabled?"Habilitada":"Pausada"}</i></summary>
        <div className="automation-rule-fields">
          <div className="automation-rule-heading"><span>Habilitar regra</span><button type="button" className={rule.enabled?"switch on":"switch"} role="switch" aria-checked={rule.enabled} aria-label={`Habilitar ${rule.title}`} disabled={busy} onClick={()=>void action("custom-toggle",{id:rule.id,enabled:!rule.enabled})}><i/></button></div>
          <small className="workflow-helper">{model?.title??"Modelo indisponível. Confira o status em Modelos do WhatsApp."}</small>
          {catalog.simulated&&<div><button type="button" className="lab-create-activity" disabled={busy||!model} onClick={()=>void action("custom-preview",{id:rule.id})}>Simular automação</button></div>}
        </div>
      </details>;
    })}</div>}
    {notice&&<p role="status" className="workflow-helper">{notice}</p>}
  </>;
}

export function ClinicReminderActions({text,rule="confirmation"}:{text:string;rule?:string}){
  const member=useAccess().member;
  return member&&supabaseConfigured&&isManager(member.role)?<ReminderActions key={member.businessId+":"+member.userId} business={member.businessId} text={text} rule={rule}/>:null;
}

type CatalogModel={
  name:string;
  title:string;
  body:string;
  requested_category:"UTILITY"|"MARKETING";
  provider_category:string|null;
  status:string;
};
type CatalogResult={models:CatalogModel[];simulated:boolean};
const modelLabels:Record<string,string>={
  DRAFT:"Rascunho", SIMULATED:"Simulado", SUBMITTING:"Aguardando confirmação",
  SUBMISSION_ERROR:"Envio não confirmado", PENDING:"Em análise", APPROVED:"Aprovado",
  REJECTED:"Rejeitado", IN_APPEAL:"Em recurso", PAUSED:"Pausado", DISABLED:"Desativado",
  UNAVAILABLE:"Indisponível", DELETED:"Excluído", PENDING_DELETION:"Exclusão pendente",
  ARCHIVED:"Arquivado", LIMIT_EXCEEDED:"Limite atingido",
};
const modelCategories:Record<string,string>={UTILITY:"Utilidade",MARKETING:"Marketing",AUTHENTICATION:"Autenticação"};
const emptyModel={title:"",text:"",category:"UTILITY"};

export function ClinicTemplateCatalog(){
  const member=useAccess().member;
  return member&&supabaseConfigured&&isManager(member.role)?<TemplateCatalog key={member.businessId+":"+member.userId} business={member.businessId}/>:null;
}

function TemplateCatalog({business}:{business:string}){
  const [catalog,setCatalog]=useState<CatalogResult|null>(null);
  const [noPhone,setNoPhone]=useState(false);
  const [draft,setDraft]=useState<typeof emptyModel|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    let current=true;
    void whatsapp<Status>(business,"status").then(async status=>{
      if(!current)return;
      if(!status.phone){setNoPhone(true);return;}
      const result=await whatsapp<CatalogResult>(business,"catalog-list");
      if(current)setCatalog(result);
    }).catch(error=>{if(current)setNotice((error as Error).message);});
    return ()=>{current=false;};
  },[business]);

  const perform=async(action:"catalog-submit"|"catalog-refresh",fields:Record<string,unknown>)=>{
    if(busy)return;
    setBusy(true);
    setNotice("");
    try {
      const {model}=await whatsapp<{model:CatalogModel}>(business,action,fields);
      setCatalog(current=>current&&({...current,models:[model,...current.models.filter(row=>row.name!==model.name)]}));
      if(action==="catalog-submit"){
        setDraft(null);
        setNotice(model.status==="SIMULATED"?"Modelo salvo em modo de teste.":"Status do modelo: "+(modelLabels[model.status]??model.status)+".");
      }
    } catch(error) {
      setNotice((error as Error).message);
      if(action==="catalog-submit")await whatsapp<CatalogResult>(business,"catalog-list").then(setCatalog).catch(()=>{});
    } finally {setBusy(false);}
  };

  return <section className="client-record-panel message-automation-settings clinic-template-catalog">
    <header><h2><MessageCircle size={18}/>Modelos do WhatsApp</h2></header>
    {noPhone&&<p className="workflow-helper">Conecte o WhatsApp da clínica em Configurações → Integrações para cadastrar modelos.</p>}
    {catalog&&<>
      <p className="workflow-helper">Ao enviar um modelo para aprovação, o DocClin encaminha o texto à Meta para análise. Depois de aprovado, o modelo pode ser usado em Conversas após a janela de 24 horas.</p>
      {catalog.simulated&&<p className="workflow-helper">Modo de teste. Os modelos são salvos apenas no DocClin.</p>}
      {!draft&&<button type="button" className="lab-create-activity" disabled={busy} onClick={()=>{setNotice("");setDraft(emptyModel);}}>Novo modelo do WhatsApp</button>}
      {draft&&<form className="automation-rule-fields" onSubmit={event=>{event.preventDefault();void perform("catalog-submit",draft);}}>
        <label className="clinical-field">Nome do modelo<input required minLength={3} maxLength={80} value={draft.title} onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
        <ClientSelect label="Categoria" labelTrigger options={["Utilidade","Marketing"]} value={modelCategories[draft.category]} onChange={value=>setDraft({...draft,category:value==="Marketing"?"MARKETING":"UTILITY"})}/>
        <label className="clinical-field">Texto do modelo<textarea required maxLength={1024} rows={4} value={draft.text} onChange={event=>setDraft({...draft,text:event.target.value})}/></label>
        <small className="workflow-helper">Variáveis disponíveis: {"{nome}"}, {"{data}"} e {"{hora}"}. Use dados fictícios ao escrever exemplos.</small>
        <div className="clinic-template-actions">
          <button type="submit" className="lab-create-activity" disabled={busy}>{catalog.simulated?"Salvar modelo de teste":"Enviar para aprovação"}</button>
          <button type="button" className="lab-create-activity" disabled={busy} onClick={()=>setDraft(null)}>Cancelar</button>
        </div>
      </form>}
      {catalog.models.length>0&&<div className="support-template-list">{catalog.models.map(model=><article key={model.name}>
        <span><strong>{model.title}</strong><p>{model.body}</p><small>{modelCategories[model.provider_category??model.requested_category]} · {modelLabels[model.status]??model.status}</small></span>
        {!catalog.simulated&&<div className="clinic-template-actions">
          <button type="button" disabled={busy} onClick={()=>void perform("catalog-refresh",{name:model.name})}>Atualizar status</button>
          {["DRAFT","SIMULATED","SUBMISSION_ERROR","SUBMITTING","REJECTED","UNAVAILABLE"].includes(model.status)&&<button type="button" disabled={busy} onClick={()=>setDraft({title:model.title,text:model.body,category:model.requested_category})}>Revisar modelo</button>}
        </div>}
      </article>)}</div>}
    </>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}

function ReminderActions({business,text,rule}:{business:string;text:string;rule:string}){
  const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[note,setNote]=useState("");
  useEffect(()=>{let active=true;void whatsapp<Status>(business,"status").then(result=>{if(active)setStatus(result);}).catch(()=>{});return()=>{active=false;};},[business]);
  if(!status?.phone)return null;
  const perform=async(action:"template"|"preview")=>{
    setBusy(true);setNote("");
    try {
      await flushStorage();
      const endpoint=rule==="confirmation"?action:action==="template"?"automation-template":"automation-preview";
      const response=await whatsapp<{status?:string;count?:number;model?:{status:string}}>(business,endpoint,{text,rule});
      const result={...response,status:response.model?.status??response.status};
      const labels:Record<string,string>={SIMULATED:"Modelo preparado no modo de teste.",PENDING:"Modelo em análise na Meta.",APPROVED:"Modelo aprovado pela Meta.",REJECTED:"Modelo rejeitado pela Meta."};
      setNote(action==="template"?(labels[result.status??""]??"Status na Meta: "+result.status):(result.count??0)+" lembrete(s) simulado(s).");
    } catch(error){setNote((error as Error).message);}
    finally{setBusy(false);}
  };
  return <div>
    <button type="button" className="lab-create-activity" disabled={busy} onClick={()=>void perform("template")}>{status.simulated?"Preparar modelo de teste":"Verificar ou enviar modelo para análise"}</button>
    {status.simulated&&<button type="button" className="lab-create-activity" disabled={busy} onClick={()=>void perform("preview")}>{rule==="confirmation"?"Simular lembretes":"Simular envio"}</button>}
    {note&&<p role="status">{note}</p>}
  </div>;
}
