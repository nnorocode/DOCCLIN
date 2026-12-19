"use client";
import {useEffect,useState} from "react";
import {MessageCircle} from "lucide-react";
import {getSupabase} from "../../lib/supabase/client";
import {useAccess} from "./AccessControl";

type Panel={test:boolean;phone:string|null};

export default function LimitAlerts(){
  const {member,manage,mode}=useAccess();
  if(!manage || !member || mode!=="supabase")return null;
  return <PanelForm key={member.businessId} business={member.businessId}/>;
}

function PanelForm({business}:{business:string}){
  const [panel,setPanel]=useState<Panel>();
  const [phone,setPhone]=useState("");
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  async function run(action:string){
    setBusy(true);
    setNotice("");
    try{
      const {data,error}=await getSupabase()!.rpc("limit_panel",{business,action,payload:{phone,consent}});
      if(error)throw new Error(error.message);
      setPanel(data);
      setPhone(data.test?"":data.phone??"");
      setConsent(false);
      if(action==="subscribe")setNotice(data.test?"Simulação ativada. Nenhuma mensagem será enviada.":"Avisos ativados.");
      if(action==="unsubscribe")setNotice("Avisos desativados.");
    }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível consultar os avisos.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{void run("read");},[business]);
  return <article className="v2-card settings-section-card settings-plan-usage">
    <header className="settings-section-head"><div><small>CONSUMO DO PLANO</small>
      <h2><MessageCircle size={18}/>Avisos por WhatsApp</h2></div>
      {panel&&<button type="button" role="switch" aria-checked={!!panel.phone} aria-label="Avisos por WhatsApp"
        className={panel.phone?"switch on":"switch"} disabled={busy||(!panel.test&&!panel.phone&&(!consent||!phone.trim()))}
        onClick={()=>void run(panel.phone?"unsubscribe":"subscribe")}><i/></button>}
    </header>
    <p>O DOCCLIN avisa a clínica quando o uso de IA, WhatsApp ou banco de dados atinge 80%, 90% ou 100% do limite do plano.</p>
    {panel&&<>
      {panel.test?<p className="workflow-helper">Modo de teste. Os avisos são simulados sem enviar mensagens.</p>:
       <label className="clinical-field">WhatsApp administrativo da clínica
        <input type="tel" value={phone} placeholder="+55 (92) 99999-9999" maxLength={22} onChange={e=>{setPhone(e.target.value);setConsent(false);}}/>
       </label>}
      {!panel.test&&<label className="access-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Autorizo o DOCCLIN a enviar avisos de consumo para este número.</label>}
      {!panel.test&&panel.phone&&phone!==panel.phone&&<button type="button" className="lab-create-activity"
        disabled={busy||!consent||!phone.trim()} onClick={()=>void run("subscribe")}>Atualizar número</button>}
    </>}
    {notice&&<p role="status" className="workflow-helper">{notice}</p>}
  </article>;
}
