"use client";

import "./clinic-template.css";
import {Transfer} from "./DocReception";

import {useEffect,useRef,useState} from "react";
import {ImagePlus,ArrowUpRight,MessageCircle,Search} from "lucide-react";
import {getSupabase,supabaseConfigured} from "../../lib/supabase/client";
import {flushStorage} from "../../lib/local-store";
import {canWrite} from "../../lib/access-control";
import {useAccess} from "./AccessControl";

type Signup={appId:string;configId:string;version:string};
type Status={phone:string|null;simulated:boolean;template:string|null;signup:Signup|null};
type Registration={status:string;registrationAccepted?:boolean};
type ConversationStatus={phone:string|null;connected:boolean|null;replyMode:"live"|"simulation"|"disabled"};
type Thread={recipient:string;contact_name:string;body:string;occurred_at:string};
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

  return <section className="client-record-panel settings-whatsapp-connection">
    <header><h3><MessageCircle size={16}/>WhatsApp da clínica</h3></header>
    <p className="workflow-helper">Para usar as conversas e os lembretes no DocClin, a clínica precisa vincular seu número a uma conta na Plataforma WhatsApp Business da Meta. Os pacientes podem usar o WhatsApp comum.</p>
    <p>{status?.phone ? status.phone+(status.simulated?" · Modo de teste, sem envio":"") : status?.signup && process.env.NEXT_PUBLIC_CLINIC_WHATSAPP_SIGNUP==="true" ? "Vincule o número usado pela clínica para atender pacientes." : status ? "A conexão aguarda configuração da Meta." : "Consultando a conexão…"}</p>
    <div className="clinic-template-actions">
    {status?.phone?<button type="button" className="lab-create-activity" onClick={disconnect} disabled={busy}>Desconectar WhatsApp</button>:<button type="button" className="lab-create-activity" onClick={connect} disabled={!sdk||busy}>Conectar WhatsApp</button>}
    {status?.phone&&<button type="button" className="lab-create-activity" onClick={()=>void checkRegistration()} disabled={busy}>Atualizar status</button>}
    </div>
    {status?.phone&&<div className="settings-whatsapp-status">
      <p role="status">{registration?.status==="CONNECTED"?"Conectado na Meta":registration?.status==="PENDING"||registration?.status==="UNREGISTERED"?"Registro pendente na Meta":registration?"Status na Meta: "+registration.status:"Status na Meta aguardando consulta"}</p>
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
  const canReply=canWrite(useAccess().member,"support","create");
  const [status,setStatus]=useState<ConversationStatus|null>(null);
  const [threads,setThreads]=useState<Thread[]>([]);
  const [messages,setMessages]=useState<Message[]>([]);
  const [chosenRecipient,select]=useState("");
  const recipient=threads.some(thread=>thread.recipient===chosenRecipient)?chosenRecipient:threads[0]?.recipient??"";
  const [replyWindow,setReplyWindow]=useState<{recipient:string;open:boolean}|null>(null);
  const windowOpen=replyWindow?.recipient===recipient?replyWindow.open:null;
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
    if(!recipient||!status?.phone)return;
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
  },[business,recipient,status?.phone,revision]);

  const send=async(event:React.FormEvent)=>{
    event.preventDefault();
    const text=draft.trim();
    if(!recipient||busy||!status?.phone||status.replyMode==="disabled"||windowOpen!==true||!text)return;
    const identity=text;
    setBusy(true);setError("");
    if(pending.current?.text!==identity||pending.current?.recipient!==recipient)pending.current={key:crypto.randomUUID(),recipient,text:identity};
    try {
      const data=await whatsapp<{status:string}>(business,"reply",{recipient,text,mode:status.replyMode,requestId:pending.current.key});
      if(data.status==="failed"||data.status==="processing")setError(statuses[data.status]);
      pending.current=null;setDraft("");
    } catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);refresh(value=>value+1);}
  };
  const selected=threads.find(thread=>thread.recipient===recipient);
  return <>
    {!status?.phone?<p role="status">{error||(status?"Você não pode enviar mensagens porque o WhatsApp da clínica está desconectado. Vá a Configurações → Integrações → WhatsApp da clínica.":"Consultando a integração…")}</p>:
    <>
    {status.replyMode==="disabled"&&<p role="status" className="workflow-helper">{status.connected===false?"Você não pode enviar mensagens porque o WhatsApp da clínica está desconectado.":status.connected===null?"Não foi possível confirmar a conexão com a Meta.":"O envio pelo WhatsApp da clínica está indisponível."} Confira Configurações → Integrações → WhatsApp da clínica.</p>}
    <div className="support-inbox-shell">
      <aside className="support-contact-list">
        <header><div className="lab-search-form client-local-search"><Search size={17} aria-hidden="true"/><input aria-label="Buscar conversa" placeholder="Buscar conversa..." value={search} onChange={event=>setSearch(event.target.value)}/></div><span>{threads.length} conversas</span>
        </header>
        <div>{threads.filter(thread=>(thread.contact_name+" "+thread.recipient).toLowerCase().includes(search.toLowerCase())).map(thread=><button key={thread.recipient} type="button" disabled={busy} className={thread.recipient===recipient?"active":""} onClick={()=>{if(thread.recipient===recipient)return;setMessages([]);setReplyWindow(null);select(thread.recipient);setDraft("");setError("");}}><i>{thread.contact_name.slice(0,2)||"WA"}</i><span><strong>{thread.contact_name||"+"+thread.recipient}</strong><small>{thread.body}</small></span></button>)}</div>
      </aside>
      {selected?<article className="support-chat">
        <header><strong>{selected.contact_name||"+"+recipient}</strong><small>{status.replyMode==="simulation"?"Teste · sem envio real":"WhatsApp da clínica"}</small>{canReply&&<Transfer business={business} recipient={recipient}/>}</header>
        {<div className="support-chat-history">{messages.map(message=><div key={message.id} className={message.direction==="inbound"?"client":"team"}><span>{message.body}<time>{new Date(message.occurred_at).toLocaleString("pt-BR")} · {statuses[message.status]}</time></span></div>)}</div>}
        {!canReply&&<p className="workflow-helper">Apenas consulta. Solicite acesso para responder.</p>}
        {canReply&&status.replyMode!=="disabled"&&windowOpen===true&&<form className="support-chat-composer" onSubmit={send}>
          <textarea className="support-message-draft" aria-label="Resposta" placeholder="Digite sua resposta…" rows={1}
            maxLength={4096} value={draft} onChange={event=>setDraft(event.target.value)}/>
          <button type="submit" className="support-send" disabled={busy||!draft.trim()}>
            <ArrowUpRight size={17} aria-hidden="true"/>
            {status.replyMode==="simulation"?"Simular resposta":"Responder"}
          </button>
        </form>}
        {status.replyMode!=="disabled"&&windowOpen===false&&<div className="support-chat-composer support-template-composer">
          <p className="workflow-helper">Aguarde uma mensagem do paciente para responder. Os lembretes são configurados em Automações de mensagens.</p>
        </div>}
      </article>:<p>{threads.length?"Selecione uma conversa.":"Nenhuma conversa recebida."}</p>}
    </div></>}
    {status?.phone&&error&&<p role="status">{error}</p>}
  </>;
}

type TemplateProps = {
  text: string;
  rule: string;
  image?: string;
  onImage?: (image: string) => void;
  seasonal?: boolean;
};

const reviewLabels: Record<string,string> = {
  SIMULATED: "Simulada · salva apenas no DocClin",
  PENDING: "Em análise pela Meta",
  SUBMITTING: "Enviando para análise",
  APPROVED: "Aprovada pela Meta",
  REJECTED: "Reprovada pela Meta",
  SUBMISSION_ERROR: "Falha ao solicitar análise",
  PAUSED: "Pausada pela Meta",
  DISABLED: "Desativada pela Meta",
};

export function ClinicReminderActions(props: TemplateProps) {
  const member = useAccess().member;
  if (!member || !supabaseConfigured || !isManager(member.role)) return null;
  return <ReminderActions key={member.businessId+":"+member.userId} business={member.businessId} {...props}/>;
}

function ReminderActions({business,text,rule,image,onImage,seasonal}: TemplateProps & {business:string}) {
  const container = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [note,setNote] = useState("");
  const [review,setReview] = useState("");
  const [simulated,setSimulated] = useState<boolean>();
  const [connected,setConnected] = useState<boolean>();
  const version = useRef(0);

  useEffect(()=>{
    const card = container.current?.closest("details");
    if (!card) return;
    const toggle = ()=>setOpen(card.open);
    toggle();
    card.addEventListener("toggle",toggle);
    return ()=>card.removeEventListener("toggle",toggle);
  },[]);

  useEffect(()=>{
    const current = ++version.current;
    setReview("");
    setNote("");
    if (!open) return;
    const timer = window.setTimeout(async()=>{
      try {
        const result = await whatsapp<{connected:boolean;simulated:boolean;status:string}>(business,"template-status",{rule,text,hasImage:Boolean(image)});
        if (version.current!==current) return;
        setConnected(result.connected);
        setSimulated(result.simulated);
        setReview(result.status);
      } catch {
        if (version.current===current) setNote("Não foi possível consultar o status do modelo.");
      }
    },450);
    return ()=>window.clearTimeout(timer);
  },[business,rule,text,image,open]);

  async function chooseImage(file:File) {
    if (!["image/jpeg","image/png"].includes(file.type) || file.size>5_000_000) {
      setNote("Escolha uma imagem JPG ou PNG de até 5 MB.");
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const data = await new Promise<string>((resolve,reject)=>{
        const reader = new FileReader();
        reader.onload = ()=>resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      onImage?.(data);
    } catch {
      setNote("Não foi possível abrir a imagem. Escolha outro arquivo.");
    } finally { setBusy(false); }
  }

  async function perform(action:"template"|"preview") {
    const current = ++version.current;
    setBusy(true);
    setNote("");
    try {
      await flushStorage();
      const endpoint = rule==="confirmation" ? action : "automation-"+action;
      const result = await whatsapp<{status?:string;duplicate?:boolean;count?:number;model?:{status:string}}>(business,endpoint,{text,rule,hasImage:Boolean(image),simulation:simulated});
      if (current!==version.current) return;
      if (action==="template") setReview(result.model?.status??result.status??"");
      else if (seasonal) setNote(result.duplicate ? "Simulação já registrada para esta data." : result.count ? "Simulação registrada com um contato fictício." : "Nenhuma nova simulação.");
      else setNote((result.count??0)+" lembrete(s) simulado(s).");
    } catch(error) {
      if (current===version.current) setNote((error as Error).message);
    } finally {setBusy(false);}
  }

  return <div ref={container} className="clinic-template-actions">
    {onImage && <>
      <input ref={picker} hidden type="file" accept="image/jpeg,image/png" aria-label="Imagem da campanha"
        onChange={event=>{
          const file=event.target.files?.[0];
          event.target.value="";
          if (file) void chooseImage(file);
        }}/>
      {image && <img src={image} alt="Prévia da imagem da campanha"/>}
      <div>
        <button type="button" className="lab-create-activity" disabled={busy} onClick={()=>picker.current?.click()}>
          <ImagePlus size={15}/>{image?"Trocar imagem":"Anexar imagem"}
        </button>
        {image && <button type="button" className="lab-create-activity" disabled={busy} onClick={()=>onImage("")}>Remover imagem</button>}
      </div>
    </>}
    {connected===false ? <small className="workflow-helper">Conecte o WhatsApp em Configurações → Integrações para solicitar aprovação.</small> :
      <div>
        <button type="button" className="lab-create-activity" disabled={busy||!text.trim()||simulated===undefined}
          onClick={()=>void perform("template")}>{simulated?"Salvar e simular aprovação":"Salvar e enviar para aprovação"}</button>
        {simulated && (!seasonal || review==="SIMULATED") && <button type="button" className="lab-create-activity" disabled={busy}
          onClick={()=>void perform("preview")}>{seasonal?"Simular campanha":rule==="confirmation"?"Simular lembretes":"Simular envio"}</button>}
      </div>}
    {connected && !review && !note && !busy && <small className="workflow-helper">Rascunho · esta versão ainda não foi enviada para análise.</small>}
    {review && <small className="workflow-helper" role="status">{reviewLabels[review]??review}</small>}
    {note && <small className="workflow-helper" role="status">{note}</small>}
  </div>;
}
