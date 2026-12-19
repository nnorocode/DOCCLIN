"use client";

import { useEffect, useRef, useState } from "react";
import { Gauge, ChevronRight } from "lucide-react";
import "./limits-preview.css";

const examples = [
  { name: "IA", left: 78, color: "#4788cf", extra: "Não", reset: "01/01/2027 às 00h" },
  { name: "WhatsApp", left: 52, color: "#299884", extra: "Sim", reset: "01/01/2027 às 00h" },
  { name: "Banco de dados", left: 91, color: "#8766ce", extra: "Não", reset: "Sem redefinição periódica" },
];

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
    document.addEventListener("pointerdown",close);
    document.addEventListener("focusin",close);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",close);
      document.removeEventListener("focusin",close);
      document.removeEventListener("keydown",escape);
    };
  },[open]);
  return <>
    <button ref={trigger} type="button" className={open?"active":""} aria-expanded={open}
      aria-label="Limites" aria-controls={open?"limits-preview":undefined} title={collapsed?"Limites":undefined}
      onClick={()=>setOpen(!open)}>
      <Gauge size={19}/><span>Limites</span>{!collapsed&&<ChevronRight size={16}/>}
    </button>
    {open&&<section ref={panel} id="limits-preview" aria-label="Limites do plano">
      <header><strong>Saldo disponível</strong><small>Prévia</small></header>
      <div className="limits-rings">
        {examples.map(({name,left,color,reset,extra},i)=>
          <div key={name} className="limits-item" tabIndex={0} aria-describedby={"limit-detail-"+i}>
            <div className="limits-ring">
              <svg viewBox="0 0 80 80" aria-hidden="true" fill="none" strokeWidth={6}>
                <circle cx="40" cy="40" r="35" stroke={color} opacity=".14"/>
                <circle cx="40" cy="40" r="35" stroke={color} strokeLinecap="round" pathLength="100"
                  strokeDasharray={left+" 100"} transform="rotate(-90 40 40)"/>
              </svg>
              <b>{left}%</b>
            </div>
            <span>{name}</span>
            <div role="tooltip" id={"limit-detail-"+i}>
              <strong>{name} · {left}% disponível</strong>
              <span>{i===2?reset:"Renova em "+reset}</span>
              <span>Limite extra · {extra}</span>
            </div>
          </div>)}
      </div>
    </section>}
  </>;
}
