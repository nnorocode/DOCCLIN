"use client";

import { useEffect, useRef, useState } from "react";
import { Gauge, ChevronRight, ChevronDown } from "lucide-react";
import "./limits-preview.css";
import {getSupabase} from "../../lib/supabase/client";
import {useAccess} from "./AccessControl";

type Balance = {used:number;quota:number|null;extra:number};
type Usage = {
  ia:Balance & {enabled:boolean;daily:number;dayLimit:number};
  wa:Balance;
  renew:string;
  dailyReset:string;
  records:{label:string;used:number;quota:number|null;unit?:"bytes"}[];
};
function remaining({quota,used,extra}:Balance) {
  if(!quota)return null;
  const available=quota+extra-used;
  return available<=0?0:available>=quota?100:Math.max(1,Math.min(99,Math.round(100*available/quota)));
}
const dateTime=(date:string)=>new Date(date).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
function recordDetail(row:Usage["records"][number]) {
  function format(value:number) {
    if(row.unit!=="bytes")return value.toLocaleString("pt-BR");
    const [scale,unit]=value>=1e9?[1e9,"GB"] as const:value>=1e6?[1e6,"MB"] as const:value>=1000?[1000,"KB"] as const:[1,"B"] as const;
    return (value/scale).toLocaleString("pt-BR",{maximumFractionDigits:2})+" "+unit;
  }
  return row.label+" · "+format(row.used)+(row.quota?" / "+format(row.quota):"");
}
function circles(data:Usage|null,error:boolean){
  const missing=[error?"Não foi possível consultar os limites.":"Consultando limites…"];
  const records=data?.records.flatMap(row=>row.quota?[remaining({...row,extra:0})!]:[])??[];
  const info=(item:Balance)=>item.extra>Math.max(0,item.used-(item.quota??0))?"Limite extra · Sim":"Limite extra · Não";
  return [
    { name:"IA", color:"#4788cf", left:data?.ia.enabled?remaining(data.ia):null,
      details:data?data.ia.enabled?["Cota mensal de perguntas","Renova em "+dateTime(data.renew),
        "Hoje · "+remaining({used:data.ia.daily,quota:data.ia.dayLimit,extra:0})+"% disponível",
        "Limite diário renova em "+dateTime(data.dailyReset),info(data.ia)]:["IA desativada para esta clínica."]:missing },
    { name:"WhatsApp", color:"#299884", left:data?remaining(data.wa):null,
      details:data?data.wa.quota?["Renova em "+dateTime(data.renew),info(data.wa)]:["Sem franquia neste plano."]:missing },
    { name:"Banco de dados", color:"#8766ce", left:records.length?Math.min(...records):null,
      details:data?[...data.records.map(recordDetail),
        "Sem redefinição periódica"]:missing },
  ];
}

export default function LimitsPreview({collapsed}:{collapsed:boolean}) {
  const [open,setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!open)return;
    function close(event:Event){
      const target=event.target as Node;
      if(!trigger.current?.contains(target)&&!panel.current?.contains(target))setOpen(false);
    }
    function escape(event:KeyboardEvent){
      if(event.key==="Escape"){setOpen(false);trigger.current?.focus();}
    }
    document.addEventListener("click",close);

    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("click",close);

      document.removeEventListener("keydown",escape);
    };
  },[open]);
  return <>
    <button ref={trigger} type="button" className={open?"active":""} aria-expanded={open}
      aria-label="Limites" aria-controls={open?"limits-preview":undefined} title={collapsed?"Limites":undefined}
      onClick={()=>setOpen(!open)}>
      <Gauge size={19}/><span>Limites</span>{!collapsed&&(open?<ChevronDown size={16}/>:<ChevronRight size={16}/>)}
    </button>
    {open&&<section ref={panel} id="limits-preview" className="gest-group-children" aria-label="Limites do plano">
      <LimitRings prefix="sidebar"/>
    </section>}
  </>;
}

export function LimitRings({prefix}:{prefix:"sidebar"|"plan"}) {
  const business=useAccess().member?.businessId;
  const [snapshot,setSnapshot]=useState<{business:string;data:Usage|null}>();
  useEffect(()=>{
    if(!business)return;
    let active=true,loading=false;
    async function refresh(){
      if(!business||loading||document.hidden)return;
      loading=true;
      try {
        const db=getSupabase();
        if(!db)throw new Error();
        const {data,error}=await db.rpc("clinic_usage",{business});
        if(error||!Array.isArray(data?.records))throw new Error();
        if(active)setSnapshot({business,data});
      }catch{
        if(active)setSnapshot({business,data:null});
      }finally{loading=false;}
    }
    void refresh();
    const timer=window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[business]);
  const current=snapshot?.business===business?snapshot?.data:undefined;
  return <div className="limits-rings">
        {circles(current??null,current===null).map(({name,left,color,details},i)=>
          <div key={name} className="limits-item" role="group" aria-label={name+(left===null?"":" · "+left+"% disponível")} aria-describedby={prefix+"-limit-detail-"+i}>
            <div className="limits-ring" tabIndex={0} style={{color}}>
              <svg viewBox="0 0 80 80" aria-hidden="true" fill="none" strokeWidth={6}>
                <circle cx="40" cy="40" r="35" stroke="currentColor" opacity=".14"/>
                <circle cx="40" cy="40" r="35" stroke="currentColor" strokeLinecap={left?"round":"butt"} pathLength="100"
                  strokeDasharray={(left??0)+" 100"} transform="rotate(-90 40 40)"/>
              </svg>
              <b>{left===null?"—":left+"%"}</b>
            </div>
            <span>{name}</span>
            <div role="tooltip" id={prefix+"-limit-detail-"+i}>
              <strong>{name}{left!==null?" · "+left+"% disponível":""}</strong>
              {details.map(line=><span key={line}>{line}</span>)}
            </div>
          </div>)}
      </div>;
}
