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
      if (error?.code === '23505' || error?.message.includes('alterado por outra pessoa')) throw new Error('Registro alterado por outra pessoa. A tela foi atualizada. Refaça a sua alteração.');
      if (error) throw new Error(`Não foi possível salvar no banco: ${error.message}`);
      if(state_key === "state:Vendas:records" && typeof window!=="undefined")window.dispatchEvent(new Event("gest-finance-refresh"));
      if (!data) throw new Error('Registro alterado por outra pessoa ou sem permissão. Recarregue antes de salvar.');
      return data;
    },
  }, error => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gest-app-toast', { detail: `Falha ao salvar: ${error.message}` }));
  });
}

export function watchLiveData(storage: RemoteStorage, businessId: string, access: {agenda:boolean; tasks:boolean; support:boolean; crm:boolean}) {
  const db = getSupabase();
  const keys = [
    ...(access.tasks ? ['state:Tarefas:cards'] : []),
    ...(access.agenda ? ['gest-agenda-events'] : []),
    ...(access.support ? ['state:Atendimento:contacts','state:Atendimento:messages'] : []),
    ...(access.crm ? ['state:CRM:leads','state:CRM:stages','gest-contact-journeys'] : []),
  ];
  if (!db || !keys.length) return;
  storage.listen(() => {
    let stopped = false, connected = false, retryRead = false;
    let running = false, requested = false;
    // Fetch related updates together, including both conversation and history.
    const sync = async () => {
      if (stopped) return;
      if (running) { requested = true; return; }
      running = true;
      try {
        const newer = keys.map(key => `and(state_key.eq."${key}",version.gt.${storage.version(key)})`);
        const {data,error} = await db.from('business_state').select('state_key,value,version')
          .eq('business_id',businessId).or(newer.join(','));
        retryRead = !!error;
        if (stopped || error || !data) return;
        const updated = await Promise.all(data.map(async row => {
          if (row.value?.includes('docclin-storage://'))
            row.value = JSON.stringify(await resolveFiles(JSON.parse(row.value), businessId));
          return storage.receive(row);
        }));
        if (!stopped && data.some((row,i)=>updated[i] && row.state_key==='state:Tarefas:cards'))
          window.dispatchEvent(new Event('gest-tasks-updated'));
        if (!stopped && updated.some(Boolean)) window.dispatchEvent(new Event('gest-data-changed'));
      } catch {
        retryRead = true;
      } finally {
        running = false;
        if (requested) { requested = false; void sync(); }
      }
    };
    const channel = db.channel('live-data:'+businessId);
    const filter = 'business_id=eq.'+businessId;
    if (access.agenda) channel.on('postgres_changes',{event:'*',schema:'public',table:'agenda_revisions',filter},event=>{
      if ('version' in event.new && event.new.version > storage.version('gest-agenda-events')) void sync();
    });
    if (access.tasks || access.support || access.crm) channel.on('postgres_changes',{event:'*',schema:'public',table:'communication_revisions',filter},event=>{
      const row = event.new;
      if ('state_key' in row && keys.includes(row.state_key) && row.version > storage.version(row.state_key)) void sync();
    });
    channel.subscribe(status=>{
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
