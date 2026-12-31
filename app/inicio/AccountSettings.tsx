"use client";
import {useEffect,useState,type FormEvent} from "react";
import {Settings,UserRound,Monitor,CheckCircle2} from "lucide-react";
import {authEmailRedirect,getSupabase} from "../../lib/supabase/client";
import {useAccess} from "./AccessControl";
import PrivacySettings from "./PrivacySettings";

type Device={id:string;agent:string|null;current:boolean;seen:string};
function describe(agent=""){
 const browser=/Edg/.test(agent)?"Edge":/Firefox|FxiOS/.test(agent)?"Firefox":/OPR/.test(agent)?"Opera":/Chrome|CriOS/.test(agent)?"Chrome":/Safari/.test(agent)?"Safari":"Navegador";
 const system=agent.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/i)?.[0]??"Dispositivo desconhecido";
 return browser+" · "+system;
}
function Sessions(){
 const [list,setList]=useState<Device[]|null>(null);
 const [limit,setLimit]=useState(5);
 const [target,setTarget]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 async function refresh(id=""){
  if(busy)return;
  setBusy(true);setMessage("");
  try{
   const {data,error}=await getSupabase()!.rpc("my_sessions",{target:id&&id!=="all"?id:null,close_others:id==="all"});
   if(error)throw error;
   setList(data);setTarget("");
   if(id)setMessage("Acesso encerrado. A atualização no outro aparelho pode levar alguns instantes.");
  }catch{setMessage("Não foi possível atualizar as sessões. Tente novamente.");}
  finally{setBusy(false);}
 }
 return <article className="v2-card settings-section-card settings-side-card account-sessions">
  <small>ACESSOS</small><h2><Monitor size={16}/> Sessão atual</h2>
  <p>Você está usando este dispositivo agora.</p>
  <button type="button" aria-expanded={!!list} disabled={busy} onClick={()=>{if(list){setLimit(5);setList(null);setTarget("");setMessage("");}else void refresh();}}>{busy?"Atualizando…":list?"Fechar sessões":"Gerenciar sessões"}</button>
  {list&&<div className="account-devices">
   {list.slice(0,limit).map(item=><div key={item.id}>
    <b>{describe(item.agent??"")}</b>
    <small>{item.current?"Este dispositivo · ":""}Última atividade registrada em {new Date(item.seen).toLocaleString("pt-BR")}</small>
    {!item.current&&<button type="button" disabled={busy} onClick={()=>setTarget(item.id)}>Desconectar</button>}
    {target===item.id&&confirmation("Desconectar esta sessão?")}
   </div>)}
   {list.length>limit&&<button type="button" onClick={()=>setLimit(limit+5)}>Ver mais sessões</button>}
   {list.length>1&&<button type="button" disabled={busy} onClick={()=>setTarget("all")}>Desconectar as outras sessões</button>}
   {target==="all"&&confirmation("Manter somente esta sessão?")}
  </div>}
  {message&&<p role="status">{message}</p>}
 </article>;
 function confirmation(text:string){
  return <div role="group" aria-label={text}><p>{text}</p><footer><button disabled={busy} onClick={()=>setTarget("")}>Cancelar</button><button disabled={busy} onClick={()=>void refresh(target)}>Confirmar</button></footer></div>;
 }
}
async function shrink(file:File){
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5242880)throw Error();
 const image=await createImageBitmap(file);
 const side=Math.min(image.width,image.height);
 const canvas=document.createElement("canvas");canvas.width=canvas.height=192;
 const ctx=canvas.getContext("2d")!;
 ctx.fillStyle="#fff";ctx.fillRect(0,0,192,192);
 ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,192,192);
 image.close();return canvas.toDataURL("image/jpeg",.82);
}
export default function AccountSettings(){
 const {member,manage}=useAccess();
 const person=member!;
 const [name,setName]=useState(person.name),[email,setEmail]=useState(person.email);
 const [photo,setPhoto]=useState(person.photo??""),[editing,setEditing]=useState(false);
 const [weekly,setWeekly]=useState<boolean|null>(null),[zone,setZone]=useState("");
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const db=getSupabase();
 const business=person.businessId;
 useEffect(()=>{
  if(!db||!manage)return;
  let active=true;
  void db.rpc("own_options",{business}).then(({data,error})=>{
   if(!active)return;
   if(error)setNotice("Não foi possível consultar o resumo semanal.");
   else {setWeekly(data.weekly);setZone(data.zone??"");}
  });
  return ()=>{active=false;};
 },[business,db,manage]);
 async function changeWeekly(){
  if(!db||busy||weekly===null)return;
  setBusy(true);
  try{
   const {data,error}=await db.rpc("own_options",{business,subscribe:!weekly,tz:Intl.DateTimeFormat().resolvedOptions().timeZone});
   if(error)throw error;
   setWeekly(data.weekly);setZone(data.zone);
   setNotice(data.weekly?"Resumo semanal ativado.":"Resumo semanal desativado.");
  }catch{setNotice("Não foi possível alterar o resumo semanal.");}finally{setBusy(false);}
 }
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!db||busy)return;
  const form=event.currentTarget,fields=new FormData(form);
  const password=String(fields.get("password")||"");
  const address=email.trim().toLowerCase();
  if(!name.trim())return setNotice("Informe seu nome.");
  if(password!==fields.get("confirm"))return setNotice("As senhas não coincidem.");
  if(password&&!fields.get("current"))return setNotice("Informe sua senha atual.");
  const messages:string[]=[];
  let failure="Não foi possível salvar o nome.";
  setBusy(true);setNotice("");
  try{
   if(person.name!==name.trim()){
    const {error}=await db.rpc("update_own_profile",{business,display_name:name.trim()});
    if(error)throw error;messages.push("Nome salvo.");
   }
   if(photo!==(person.photo??"")){
    failure="Não foi possível salvar a foto.";
    const {error}=await db.rpc("own_options",{business,new_photo:photo});
    if(error)throw error;messages.push("Foto atualizada.");
   }
   if(password){
    failure="Não foi possível alterar a senha. Confira a senha atual e a nova senha.";
    const {error}=await db.auth.updateUser({password,current_password:String(fields.get("current"))});
    if(error)throw error;messages.push("Senha alterada.");
    form.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input=>{input.value="";});
   }
   if(address!==person.email.toLowerCase()){
    failure="Não foi possível solicitar a troca de e-mail.";
    const {error}=await db.auth.updateUser({email:address},{emailRedirectTo:authEmailRedirect()});
    if(error)throw error;messages.push("Confirme a troca de e-mail nos links recebidos.");
   }
   setEditing(false);setNotice(messages.join(" ")||"Nenhuma alteração para salvar.");
  }catch{setNotice([...messages,failure].join(" "));}
  finally{setBusy(false);if(messages.length)window.dispatchEvent(new Event("gest-access-refresh"));}
 }
 const avatar=editing?photo:person.photo;
 return <section className="settings-content-grid">
  <article className="v2-card settings-section-card settings-profile-card">
   <header className="settings-section-head"><div><small>MINHA CONTA</small><h2><Settings size={18}/>Perfil e notificações</h2></div><UserRound size={21}/></header>
   <div className="settings-profile-summary"><i>{avatar?<img src={avatar} alt="Foto de perfil"/>:person.name.split(" ").slice(0,2).map(p=>p[0]).join("")}</i>
    <span><b>{person.name}</b><small>{person.email}</small></span>
    {!editing&&<button type="button" disabled={busy} onClick={()=>{setName(person.name);setEmail(person.email);setPhoto(person.photo??"");setNotice("");setEditing(true);}}>Editar perfil</button>}
   </div>
   {editing&&<form onSubmit={save} className="account-edit">
    <div className="settings-form-grid">
     <label>Nome completo<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
     <label>E-mail de acesso<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    </div>
    <div className="account-photo"><button type="button" disabled={busy} onClick={e=>e.currentTarget.parentElement?.querySelector("input")?.click()}>Alterar foto</button><input hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async e=>{
     const file=e.target.files?.[0];e.target.value="";if(!file)return;
     setBusy(true);try{setPhoto(await shrink(file));setNotice("");}catch{setNotice("Escolha uma foto JPG, PNG ou WebP de até 5 MB.");}finally{setBusy(false);}
    }}/>{photo&&<button type="button" onClick={()=>setPhoto("")}>Remover foto</button>}</div>
    <p>O e-mail e a senha valem para todas as clínicas da conta. Para manter sua senha, deixe os campos abaixo em branco.</p>
    <div className="settings-form-grid">
     <label>Senha atual<input type="password" name="current" autoComplete="current-password"/></label>
     <label>Nova senha<input type="password" name="password" minLength={8} autoComplete="new-password"/></label>
     <label>Confirmar nova senha<input type="password" name="confirm" autoComplete="new-password"/></label>
    </div>
    <footer><button type="submit" disabled={busy} className="v2-primary"><CheckCircle2 size={15}/>Salvar alterações</button>
    <button type="button" disabled={busy} onClick={()=>{setEditing(false);setNotice("");}}>Cancelar</button></footer>
   </form>}
   {manage&&<button className="settings-toggle" type="button" role="switch" aria-checked={weekly===true} disabled={busy||weekly===null} onClick={changeWeekly}>
     <span><b>Resumo por e-mail</b><small>Indicadores e compromissos toda segunda-feira às 8h{weekly&&zone?" ("+zone.replaceAll("_"," ")+")":""}.</small></span>
     <i className={weekly?"switch on":"switch"}><em/></i>
   </button>}
   {notice&&<p className="workflow-helper" role="status">{notice}</p>}
  </article>
  <Sessions/>
  <PrivacySettings/>
 </section>;
}
