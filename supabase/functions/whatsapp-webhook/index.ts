import {createHandler} from './handler.ts';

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
  },
}));
