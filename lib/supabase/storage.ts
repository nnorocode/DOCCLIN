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
