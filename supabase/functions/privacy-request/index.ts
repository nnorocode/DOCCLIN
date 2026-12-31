import {createClient} from "npm:@supabase/supabase-js@2";
import {escape,page} from "../_shared/email.ts";
// Exclusão da própria conta e pedidos sobre dados pessoais. A pessoa vem sempre do login, nunca do corpo do pedido.
const support="contact@nnorocode.com";
const kinds:Record<string,string>={closure:"Encerramento da clínica",copy:"Cópia dos dados da clínica",other:"Pedido sobre dados pessoais"};
Deno.serve(async request=>{
 const origin=request.headers.get("origin");
 const allowed=[Deno.env.get("APP_ORIGIN"),...(Deno.env.get("APP_ORIGINS")??"").split(",")].map(value=>value?.trim().replace(/\/+$/,"")).filter(Boolean);
 if(allowed.includes("https://docclin-teste.onrender.com"))allowed.push("https://docclin.nnorocode.com");
 if(!origin||!allowed.includes(origin))return new Response(null,{status:403});
 const headers={"Vary":"Origin","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
 const reply=(body:object,status=200)=>Response.json(body,{status,headers});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return reply({error:"method_not_allowed"},405);
 const authorization=request.headers.get("authorization")??"",url=Deno.env.get("SUPABASE_URL")!;
 if(!authorization.startsWith("Bearer "))return reply({error:"unauthorized"},401);
 const options={auth:{persistSession:false}};
 const {data:{user}}=await createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{...options,global:{headers:{Authorization:authorization}}}).auth.getUser();
 if(!user)return reply({error:"unauthorized"},401);
 const text=await request.text();
 let input;try{input=text.length<8192?JSON.parse(text):null;}catch{input=null;}
 const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,options);
 if(input?.action==="close_account"){
  const {error}=await db.rpc("close_account",{person:user.id});
  if(error)return reply({error:error.message==="Conta de Diretor"?"owner":"unavailable"},error.message==="Conta de Diretor"?409:503);
  // Exclusão reversível no Auth: apaga e-mail, senha, sessões e provedores, e mantém só o número interno citado nos registros.
  const {error:failed}=await db.auth.admin.deleteUser(user.id,true);
  return failed?reply({error:"unavailable"},503):reply({closed:true});
 }
 if(typeof input?.action!=="string"||!Object.hasOwn(kinds,input.action)||typeof input.business!=="string"||!/^[0-9a-f-]{36}$/i.test(input.business)
  ||input.detail!==undefined&&(typeof input.detail!=="string"||input.detail.length>1000))return reply({error:"invalid_request"},400);
 const {data,error}=await db.rpc("open_privacy_request",{person:user.id,business:input.business,kind:input.action,detail:input.detail??""});
 if(error||!data)return reply({error:error?.message==="Limite de pedidos por dia"?"limit":"refused"},error?.message==="Limite de pedidos por dia"?429:403);
 const protocol=String(data.protocol).slice(0,8).toUpperCase(),title=kinds[input.action],key=Deno.env.get("RESEND_API_KEY");
 const row=(label:string,value:string)=>'<p style="margin:0 0 8px;font-size:15px"><span style="color:#556980">'+label+'</span><br><b>'+escape(value)+'</b></p>';
 const send=(to:string,replyTo:string,subject:string,body:string,footer:string)=>fetch("https://api.resend.com/emails",{method:"POST",headers:{
  Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"privacy/"+data.protocol+"/"+(to===support?"equipe":"pessoa")
 },body:JSON.stringify({from:"DOCCLIN <privacidade@docclin.nnorocode.com>",to:[to],reply_to:replyTo,subject,html:page(title,"Protocolo "+protocol,
  '<h1 style="margin:18px 0 16px;font-size:25px;line-height:1.2;letter-spacing:-.6px">'+title+'</h1>'+body,footer)}),signal:AbortSignal.timeout(10000)}).then(result=>result.ok,()=>false);
 const notified=!!key&&await send(support,data.email,"DOCCLIN · "+title+" · "+protocol,
  row("Protocolo",protocol)+row("Clínica",data.clinic)+row("Pessoa",data.name+" ("+data.email+")")+(input.detail?.trim()?row("Mensagem",input.detail.trim()):""),"Confirme a identidade da pessoa antes de atender o pedido.");
 if(notified)await send(data.email,support,"Recebemos seu pedido · "+protocol,
  '<p style="margin:0 0 16px;font-size:15px;line-height:1.6">Seu pedido chegou à equipe DOCCLIN. A resposta virá por este e-mail.</p>'+row("Protocolo",protocol)+row("Clínica",data.clinic),
  "Se você não fez este pedido, responda a este e-mail.");
 return reply({protocol,notified});
});
