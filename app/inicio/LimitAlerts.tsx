"use client";
import {useEffect,useState} from "react";
import {MessageCircle} from "lucide-react";
import {getSupabase} from "../../lib/supabase/client";
import {useAccess} from "./AccessControl";

type Alert={resource:string;threshold:number;status:string;created_at:string};
type Panel={test:boolean;phone:string|null;alerts:Alert[]};
const labels:Record<string,string>={simulated:"Simulado",pending:"Na fila",processing:"Processando",accepted:"Aceito pela Meta",failed:"Falha no envio"};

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
      if(action==="check")setNotice("Verificação concluída sem envio real.");
    }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível consultar os avisos.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{void run("read");},[business]);
  return <article className="v2-card settings-section-card settings-plan-usage">
    <header className="settings-section-head"><div><small>CONSUMO DO PLANO</small>
      <h2><MessageCircle size={18}/>Avisos por WhatsApp</h2></div>
      {panel&&<span className="settings-plan-badge">{panel.phone?"Ativados":"Desativados"}</span>}
    </header>
    <p>A Noro Code avisa a clínica quando o uso de IA, WhatsApp, usuários, pacientes, catálogo ou arquivos atinge 80%, 90% e 100%. Cada faixa gera no máximo um aviso por recurso no ciclo.</p>
    {panel&&<>
      {panel.test?<p className="workflow-helper">Modo de teste. Os avisos são simulados sem enviar mensagens.</p>:
       <label className="clinical-field">WhatsApp administrativo da clínica
        <input type="tel" value={phone} placeholder="+55 (92) 99999-9999" maxLength={22} onChange={e=>{setPhone(e.target.value);setConsent(false);}}/>
       </label>}
      {!panel.test&&<label className="access-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Autorizo o DOCCLIN a enviar avisos de consumo para este número.</label>}
      <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
        {(!panel.phone||!panel.test)&&<button type="button" className="lab-create-activity" disabled={busy||(!panel.test&&!consent)} onClick={()=>void run("subscribe")}>
          {panel.test?"Ativar simulação":panel.phone?"Atualizar número":"Ativar avisos"}</button>}
        {panel.phone&&panel.test&&<button type="button" className="lab-create-activity" disabled={busy} onClick={()=>void run("check")}>Verificar consumo</button>}
        {panel.phone&&<button type="button" className="lab-create-activity" disabled={busy} onClick={()=>void run("unsubscribe")}>Desativar avisos</button>}
      </div>
      {panel.alerts.map(a=><p className="workflow-helper" key={a.resource+a.created_at+a.threshold}>
        {new Date(a.created_at).toLocaleString("pt-BR")} · {labels[a.status]} · {a.resource} atingiu {a.threshold}% do limite do plano.
      </p>)}
    </>}
    {notice&&<p role="status" className="workflow-helper">{notice}</p>}
  </article>;
}
