import { getSupabase } from './client';
import { RemoteStorage, type StateRow } from '../remote-storage';
import { resolveFiles, storeFiles } from './files';

export function businessStorage(businessId: string) {
  const db = getSupabase();
  if (!db) throw new Error('Supabase ainda não configurado.');
  return new RemoteStorage({
    async load() {
      const rows: StateRow[] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await db.from('business_state').select('state_key,value,version').eq('business_id', businessId).order('state_key').range(offset, offset + 199);
        if (error) throw new Error(`Não foi possível carregar os dados: ${error.message}`);
        for (const row of data ?? []) {
          let value = row.value;
          if (value !== null && value.includes('docclin-storage://')) value = JSON.stringify(await resolveFiles(JSON.parse(value),businessId));
          rows.push({...row,value});
        }
        if (!data || data.length < 200) return rows;
      }
    },
    async write(state_key, module, value, version) {
      let storedValue = value;
      if (value !== null && value.includes('data:')) {
        try { storedValue = JSON.stringify(await storeFiles(JSON.parse(value),businessId,state_key.startsWith("gest-client-documents-") ? "clinical" : module)); }
        catch (error) { if (!(error instanceof SyntaxError)) throw error; }
      }
      const { data, error } = await db.rpc('write_business_state',{business:businessId,state_key,value:storedValue,expected_version:version});
      if (error?.code === 'P4001') throw new Error(error.message);
      if (error) throw new Error(error.code === '23505' ? 'Registro alterado por outra pessoa. Recarregue antes de salvar.' : `Não foi possível salvar no banco: ${error.message}`);
      if(state_key === "state:Vendas:records" && typeof window!=="undefined")window.dispatchEvent(new Event("gest-finance-refresh"));
      if (!data) throw new Error('Registro alterado por outra pessoa ou sem permissão. Recarregue antes de salvar.');
      return data;
    },
  }, error => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gest-app-toast', { detail: `Falha ao salvar: ${error.message}` }));
  });
}

export function watchAgenda(storage: RemoteStorage, businessId: string) {
  const db = getSupabase();
  if (!db) return;
  storage.listen(() => {
    const key = 'gest-agenda-events';
    let stopped = false, connected = false, retryRead = false;
    // Re-read through the ordinary RLS policies, including after reconnects.
    const sync = async () => {
      const {data, error} = await db.from('business_state').select('state_key,value,version')
        .eq('business_id',businessId).eq('state_key',key).gt('version',storage.version(key)).maybeSingle();
      retryRead = !!error;
      if (stopped || error || !data) return;
      if (await storage.receive(data) && !stopped)
        window.dispatchEvent(new CustomEvent('gest-data-changed',{detail:{key}}));
    };
    const channel = db.channel('agenda:'+businessId)
      .on('postgres_changes',{event:'*',schema:'public',table:'agenda_revisions',filter:'business_id=eq.'+businessId},event=>{
        if ('version' in event.new && event.new.version > storage.version(key)) void sync();
      }).subscribe(status=>{
        connected = status === 'SUBSCRIBED';
        if (connected && !stopped) void sync();
      });
    const check = () => { if (!document.hidden) void sync(); };
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    const retry = window.setInterval(()=>{ if (!connected || retryRead) check(); },4000);
    return () => {
      stopped = true;
      window.clearInterval(retry);
      window.removeEventListener('online',check);
      document.removeEventListener('visibilitychange',check);
      void db.removeChannel(channel);
    };
  });
}
