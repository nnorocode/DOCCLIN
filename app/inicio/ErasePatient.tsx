"use client";
import {useState} from "react";
import {getSupabase} from "../../lib/supabase/client";
import {flushStorage,refreshStorage} from "../../lib/local-store";
import {appModules} from "../../lib/access-control";

/** Exclusão definitiva. O banco decide: só apaga quem não tem atendimento, agenda, documento ou valor. */
export default function ErasePatient({business,patient,name,onErased}:{business:string;patient:string;name:string;onErased:()=>void}){
 const [asking,setAsking]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function erase(){
  setBusy(true);setMessage("");
  try{
   await flushStorage();
   const {data,error}=await getSupabase()!.rpc("erase_patient",{business,patient});
   if(error)throw error;
   if(!data.erased){
    const areas=(data.ties as string[]).map(tie=>appModules.find(([id])=>id===tie)?.[1]??tie).map(area=>area==="Atendimento"?"Mensagens":area);
    setMessage("Este paciente tem registros em "+[...new Set(areas)].join(", ")+". Prontuários e lançamentos precisam ser guardados pelo prazo da lei. Mude o status para Inativo.");
    setAsking(false);return;
   }
   await refreshStorage();
   window.dispatchEvent(new CustomEvent("gest-app-toast",{detail:"Paciente excluído definitivamente."}));
   onErased();
  }catch{setMessage("Não foi possível excluir agora. Tente novamente.");}
  finally{setBusy(false);}
 }
 return <section className="client-erase" aria-label="Exclusão do paciente">
  {asking?<><p>Excluir <b>{name}</b> definitivamente? O cadastro sai também do histórico e das conversas. Não dá para desfazer.</p>
   <button type="button" disabled={busy} onClick={()=>setAsking(false)}>Manter</button><button type="button" disabled={busy} onClick={()=>void erase()}>{busy?"Excluindo…":"Excluir definitivamente"}</button></>
   :<button type="button" onClick={()=>{setAsking(true);setMessage("");}}>Excluir paciente</button>}
  {message&&<p role="alert">{message}</p>}
 </section>;
}
