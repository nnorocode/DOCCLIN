'use client';
import { useEffect, useRef, useState } from 'react';
import { getSupabase } from './supabase/client';
import { trackStorageWork, publishFinanceSnapshot } from './local-store';
import type { FinanceTransaction } from '../app/inicio/finance-model';

export function useFinanceLedger(businessId?: string) {
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const versions = useRef<Record<string, number>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const errorToast = (cause: unknown) => window.dispatchEvent(new CustomEvent('gest-app-toast', { detail: cause instanceof Error ? cause.message : 'Não foi possível carregar o financeiro.' }));
  useEffect(() => {
    let active = true;
    setTransactions([]); versions.current={};
    const load = async () => {
      const db = getSupabase(); if (!db || !businessId) return;
      const rows: Array<{id:string;data:FinanceTransaction;version:number}> = [];
      for (let offset = 0; ; offset += 200) {
        const {data,error} = await db.from('financial_transactions').select('id,data,version').eq('business_id', businessId).order('id').range(offset, offset + 199);
        if (error) throw new Error(error.message);
        rows.push(...(data ?? [])); if ((data?.length ?? 0) < 200) break;
      }
      if (active) { versions.current = Object.fromEntries(rows.map(row => [row.id,row.version])); setTransactions(rows.map(row => row.data)); publishFinanceSnapshot(JSON.stringify(rows.map(row=>row.data))); }
    };
    const refresh = () => { void load().catch(errorToast); };
    refresh(); window.addEventListener('gest-finance-refresh', refresh);
    return () => { active = false; window.removeEventListener('gest-finance-refresh', refresh); };
  }, [businessId]);
  const run = <T,>(action: () => Promise<T>) => {
    const work = queue.current.catch(() => {}).then(action);
    queue.current = work; return trackStorageWork(work);
  };
  const save = (transaction: FinanceTransaction) => run(async () => {
    if(transaction.source!=="manual")throw new Error("Cadastre a venda ou o atendimento na área de origem.");
    const db = getSupabase(); if (!db || !businessId) throw new Error('Empresa indisponível.');
    const {error} = await db.rpc('save_finance_batch', {business:businessId, documents:[transaction], versions:{[transaction.id]:versions.current[transaction.id] ?? 0}});
    if(error) throw new Error(error.message);
    versions.current[transaction.id] = (versions.current[transaction.id] ?? 0) + 1;
    window.dispatchEvent(new Event("gest-finance-refresh"));
    setTransactions(current => current.some(row => row.id === transaction.id) ? current.map(row => row.id === transaction.id ? transaction : row) : [transaction,...current]);
  });
  const settle = (transactionId:string, installmentId:string, action:'settle'|'cancel'|'reopen', paymentDate?: string) => run(async () => {
    const db = getSupabase(); if (!db || !businessId) throw new Error('Empresa indisponível.');
    const {data,error} = await db.rpc('settle_financial_installment', {business:businessId,transaction_id:transactionId,installment_id:installmentId,action,expected_version:versions.current[transactionId] ?? 0, ...(paymentDate ? { payment_date: paymentDate } : {})});
    if(error) throw new Error(error.message);
    versions.current[transactionId] = data.version;
    window.dispatchEvent(new Event("gest-finance-refresh"));
    setTransactions(current => current.map(row => row.id === transactionId ? data.data as FinanceTransaction : row));
  });
  const registerCommission = (id:string,sourceId:string,professional:string,rate:number) => run(async () => {
    const db=getSupabase(); if(!db||!businessId)throw new Error('Empresa indisponível.');
    const {data,error}=await db.rpc('register_manual_commission',{business:businessId,commission_id:id,source_id:sourceId,professional,rate});
    if(error)throw new Error(error.message);
    versions.current[data.data.id]=data.version;
    setTransactions(current=>[data.data,...current.filter(row=>row.id!==data.data.id)]);
    window.dispatchEvent(new Event('gest-finance-refresh'));
  });
  return {transactions,save,settle,registerCommission};
}
