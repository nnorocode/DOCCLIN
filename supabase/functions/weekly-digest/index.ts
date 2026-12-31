import {createClient} from "npm:@supabase/supabase-js@2";
import {report} from "./report.ts";
Deno.serve(async request=>{
 const key=Deno.env.get("RESEND_API_KEY");
 if(request.method==="GET")return Response.json({configured:!!key});
 // Cancelamento em um clique, chamado pelo programa de e-mail (RFC 8058). O código vale só para isso.
 const cancel=new URL(request.url).searchParams.get("cancelar");
 if(cancel!==null){
  if(request.method!=="POST"||!/^[0-9a-f-]{36}$/i.test(cancel))return new Response(null,{status:400});
  const {error}=await createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}}).rpc("cancel_weekly_digest",{code:cancel});
  return new Response(null,{status:error?503:200});
 }
 const credential=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(request.method!=="POST"||!credential)return new Response(null,{status:403});
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 if((await db.rpc("limit_worker_authorized",{credential})).data!==true)return new Response(null,{status:403});
 if(!key)return new Response(null,{status:503});
 const {data:rows,error}=await db.rpc("claim_weekly_digest");
 if(error)return new Response(null,{status:500});
 let sent=0;
 for(const row of rows){
  const args={biz:row.business_id,person:row.user_id,week:row.monday};
  try{
   const {data,error}=await db.rpc("weekly_payload",args);
   if(error||!data||data.email.endsWith(".example"))continue;
   const {data:code,error:missing}=await db.rpc("weekly_cancel_code",{biz:args.biz,person:args.person});
   if(missing||!code)continue;
   const result=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
    Authorization:"Bearer "+key,"Content-Type":"application/json",
    "Idempotency-Key":["weekly",args.biz,args.person,args.week].join("/")
   },body:JSON.stringify({from:"DOCCLIN <resumo@docclin.nnorocode.com>",to:[data.email],subject:"Resumo da semana · "+data.clinic.replace(/\s+/g," "),html:report(data,args.week,"https://docclin.nnorocode.com/cancelar-resumo?codigo="+code),
    headers:{"List-Unsubscribe":"<"+Deno.env.get("SUPABASE_URL")+"/functions/v1/weekly-digest?cancelar="+code+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}}),signal:AbortSignal.timeout(7000)});
   if(!result.ok)continue;
   if(!(await db.rpc("sent_weekly_digest",args)).error)sent++;
  }catch{console.warn("Falha no resumo semanal");}
 }
 return Response.json({sent,claimed:rows.length});
});
