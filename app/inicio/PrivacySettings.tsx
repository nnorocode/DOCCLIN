"use client";
import {useState} from "react";
import Link from "next/link";
import {ShieldCheck} from "lucide-react";
import {clearLocalAuthSession,getSupabase} from "../../lib/supabase/client";
import {company} from "../../lib/company";
import {useAccess} from "./AccessControl";

type Choice="close_account"|"closure"|"copy"|"other";
const texts:Record<Choice,{label:string;explain:string;confirm:string}>={
 close_account:{label:"Excluir minha conta",explain:"Seu acesso termina agora em todas as clínicas. Nome, e-mail, telefone, foto e senha são removidos, e isso não pode ser desfeito. Os registros que você fez continuam na clínica.",confirm:"Excluir definitivamente"},
 closure:{label:"Encerrar a clínica",explain:"Nossa equipe confirma o pedido por e-mail e combina a entrega do que a clínica precisa guardar por lei. Nada é apagado agora.",confirm:"Enviar pedido"},
 copy:{label:"Pedir cópia dos dados",explain:"Nossa equipe confirma o pedido por e-mail e combina a forma segura de entrega.",confirm:"Enviar pedido"},
 other:{label:"Outro pedido sobre meus dados",explain:"Conte o que você precisa: acessar, corrigir, saber com quem compartilhamos ou outro direito. Não inclua dados de pacientes.",confirm:"Enviar pedido"},
};
export default function PrivacySettings(){
 const member=useAccess().member!;
 const [choice,setChoice]=useState<Choice|null>(null),[detail,setDetail]=useState(""),[word,setWord]=useState("");
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const options:Choice[]=member.role==="owner"?["copy","closure","other"]:["close_account","other"];
 const contact="Tente novamente ou escreva para "+company.email+".";
 async function send(){
  const db=getSupabase();
  if(!choice||!db||busy)return;
  setBusy(true);setMessage("");
  try{
   const {data,error}=await db.functions.invoke("privacy-request",{body:choice==="close_account"?{action:choice}:{action:choice,business:member.businessId,detail:detail.trim()}});
   if(error){
    const reason=await (error as {context?:Response}).context?.json().catch(()=>null) as {error?:string}|null|undefined;
    setMessage(reason?.error==="limit"?"Você já enviou vários pedidos hoje. Aguarde a resposta ou escreva para "+company.email+"."
     :reason?.error==="owner"?"Você é Diretor de uma clínica. Peça o encerramento dela antes de excluir a conta.":"Não foi possível concluir. "+contact);
    return;
   }
   if(choice==="close_account"){
    await db.auth.signOut({scope:"local"}).catch(()=>undefined);clearLocalAuthSession();
    window.location.replace("/entrar");return;
   }
   setMessage(data.notified?"Pedido enviado. Protocolo "+data.protocol+". A resposta virá por e-mail.":"Pedido registrado com o protocolo "+data.protocol+", mas o aviso à equipe falhou. Escreva para "+company.email+" e informe o protocolo.");
   setChoice(null);setDetail("");
  }catch{setMessage("Não foi possível concluir. "+contact);}
  finally{setBusy(false);}
 }
 const pick=(next:Choice|null)=>{setChoice(next);setWord("");setDetail("");setMessage("");};
 return <article className="v2-card settings-section-card settings-side-card account-sessions account-privacy">
  <small>LGPD</small><h2><ShieldCheck size={16}/> Privacidade e dados</h2>
  <p>Veja a <Link href="/privacidade" target="_blank">Política de privacidade</Link> e os <Link href="/termos" target="_blank">Termos de uso</Link>.</p>
  {!choice&&options.map(id=><button type="button" key={id} onClick={()=>pick(id)}>{texts[id].label}</button>)}
  {choice&&<div role="group" aria-label={texts[choice].label}>
   <p><b>{texts[choice].label}</b><br/>{texts[choice].explain}</p>
   {choice==="close_account"
    ?<label>Digite EXCLUIR para confirmar<input value={word} autoComplete="off" onChange={event=>setWord(event.target.value)}/></label>
    :<label>{choice==="other"?"Seu pedido":"Observação (opcional)"}<textarea rows={3} maxLength={1000} value={detail} onChange={event=>setDetail(event.target.value)}/></label>}
   <footer><button type="button" disabled={busy} onClick={()=>pick(null)}>Cancelar</button>
   <button type="button" disabled={busy||choice==="close_account"&&word.trim().toUpperCase()!=="EXCLUIR"||choice==="other"&&!detail.trim()} onClick={()=>void send()}>{busy?"Enviando…":texts[choice].confirm}</button></footer>
  </div>}
  {message&&<p role="status">{message}</p>}
 </article>;
}
