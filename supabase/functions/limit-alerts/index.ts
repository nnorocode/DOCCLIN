import {createClient} from "npm:@supabase/supabase-js@2";

Deno.serve(async request=>{
  const credential=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(request.method!=="POST"||!credential)return new Response(null,{status:403});
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
     {auth:{persistSession:false,autoRefreshToken:false}});
  const authorized=await db.rpc("limit_worker_authorized",{credential});
  if(authorized.data!==true)return new Response(null,{status:403});
  const phone=Deno.env.get("DOCCLIN_PLATFORM_PHONE_ID");
  const token=Deno.env.get("DOCCLIN_PLATFORM_TOKEN");
  const template=Deno.env.get("DOCCLIN_LIMIT_TEMPLATE");
  if(Deno.env.get("DOCCLIN_LIMIT_SEND")!=="enabled"||!phone?.match(/^\d+$/)||!token||!template)
    return Response.json({enabled:false});
  const {data,error}=await db.rpc("claim_limit_alerts");
  if(error)return new Response(null,{status:503});
  for(const row of data){
    let accepted=false;
    try {
      const response=await fetch("https://graph.facebook.com/v26.0/"+phone+"/messages",{
        method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        signal:AbortSignal.timeout(8000),
        body:JSON.stringify({messaging_product:"whatsapp",to:row.recipient,type:"template",
          template:{name:template,language:{code:"pt_BR"},components:[{type:"body",parameters:[
            {type:"text",text:row.resource_name},{type:"text",text:String(row.level_value)+"%"}
          ]}]}})
      });
      accepted=response.ok && !!(await response.json()).messages?.[0]?.id;
    } catch { /* Never retry an ambiguous delivery automatically. */ }
    const result=await db.rpc("finish_limit_alert",{alert_id:row.alert_id,accepted});
    if(result.error) return new Response(null,{status:503});
  }
  return Response.json({processed:data.length});
});
