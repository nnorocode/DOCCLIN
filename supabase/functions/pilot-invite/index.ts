import {createClient} from "npm:@supabase/supabase-js@2";
import {bearerMatches} from "../resend-test/handler.ts";
import {message} from "./message.ts";
// Uso interno da Noro Code. O navegador não chama esta função e o plano nunca vem do pedido.
Deno.serve(async request=>{
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("RESEND_API_KEY");
 const reply=(body:object,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(request.method!=="POST"||!await bearerMatches(request,service))return reply({error:"unauthorized"},403);
 if(!key)return reply({error:"email_not_configured"},503);
 const {request_id}=await request.json().catch(()=>({}));
 if(typeof request_id!=="string"||!/^[0-9a-f-]{36}$/i.test(request_id))return reply({error:"invalid_request"},400);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,service!,{auth:{persistSession:false}});
 const {data:invitation,error}=await db.rpc("invite_pilot",{request_id});
 if(error||!invitation)return reply({error:"invitation_unavailable"},409);
 const {data:pilot,error:failed}=await db.rpc("pilot_message",{invitation});
 if(failed||!pilot)return reply({error:"invitation_unavailable"},503);
 const origin=Deno.env.get("APP_ORIGIN")?.replace(/\/+$/,"");
 const site=!origin||origin==="https://docclin-teste.onrender.com"?"https://docclin.nnorocode.com":origin;
 try{
  const sent=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
   Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"pilot/"+invitation
  },body:JSON.stringify({from:"DOCCLIN <convites@docclin.nnorocode.com>",to:[pilot.email],subject:"Seu convite para usar o DOCCLIN Pro por 2 meses",html:message(pilot,site+"/cadastro?convite="+invitation)}),signal:AbortSignal.timeout(10000)});
  // Um novo pedido gera outro link e invalida este.
  if(!sent.ok)return reply({error:"provider_rejected",provider_status:sent.status},502);
  return reply({ok:true});
 }catch{return reply({error:"provider_unavailable"},503);}
});
