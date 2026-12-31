import {createClient} from "npm:@supabase/supabase-js@2";
import {report} from "./report.ts";
Deno.serve(async request=>{
 const key=Deno.env.get("RESEND_API_KEY");
 if(request.method==="GET")return Response.json({configured:!!key});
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
   const result=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
    Authorization:"Bearer "+key,"Content-Type":"application/json",
    "Idempotency-Key":["weekly",args.biz,args.person,args.week].join("/")
   },body:JSON.stringify({from:"DOCCLIN <resumo@docclin.nnorocode.com>",to:[data.email],subject:"Resumo da semana · "+data.clinic.replace(/\s+/g," "),html:report(data,args.week)}),signal:AbortSignal.timeout(7000)});
   if(!result.ok)continue;
   if(!(await db.rpc("sent_weekly_digest",args)).error)sent++;
  }catch{console.warn("Falha no resumo semanal");}
 }
 return Response.json({sent,claimed:rows.length});
});
