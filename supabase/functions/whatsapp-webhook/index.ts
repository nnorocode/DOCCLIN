import {createHandler} from './handler.ts';
import {service, rpc} from '../_shared/assistant-runtime.ts';
import {deliveryEnabled,sendClinicMessage,type ClinicLink} from '../_shared/clinic-whatsapp.ts';

async function respondToNewConversations(payload:Record<string,unknown>){
  const db=service();
  for(const entry of Array.isArray(payload.entry)?payload.entry:[]){
    for(const change of Array.isArray(entry?.changes)?entry.changes:[]){
      const data=change?.value;
      const phone=data?.metadata?.phone_number_id;
      if(change?.field!=='messages'||typeof entry.id!=='string'||typeof phone!=='string'||!Array.isArray(data.messages))continue;
      const messages=data.messages.filter((message:unknown)=>message!==null&&typeof message==='object'&&'id' in message&&typeof message.id==='string');
      if(!messages.length)continue;
      const {data:connection,error}=await db.from('clinic_whatsapp_connections')
        .select('business_id,account_id,phone_id,display_phone,token_encrypted,dry_run,reminder_template')
        .match({account_id:entry.id,phone_id:phone}).maybeSingle();
      if(error)throw new Error('database');
      if(!connection)continue;
      const link=connection as ClinicLink;
      if(!link.dry_run&&!deliveryEnabled(link))continue;
      for(const message of messages){
        const rows=await rpc(db,'clinic_whatsapp_virtual_welcome',{business:link.business_id,sender:phone,message_id:message.id});
        const welcome=rows?.[0];
        if(!welcome||welcome.greeting.length>4096)continue;
        await sendClinicMessage(db,link,welcome.recipient,'welcome:'+message.id,welcome.greeting,{
          type:'text',text:{body:welcome.greeting,preview_url:false},
        });
      }
    }
  }
}

Deno.serve(createHandler({
  env: name => Deno.env.get(name),
  persist: async (digest, payload) => {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) throw new Error('configuration');
    const response = await fetch(`${url}/rest/v1/rpc/route_clinic_whatsapp_webhook`, {
      method: 'POST',
      headers: {apikey:key, Authorization:`Bearer ${key}`, 'Content-Type':'application/json'},
      body: JSON.stringify({digest,event:payload}),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('persistence');
    await response.body?.cancel();
    await respondToNewConversations(payload);
  },
}));
