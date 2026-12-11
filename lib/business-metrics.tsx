'use client';
import { useEffect, useMemo, useReducer, type ReactNode } from 'react';
import {BusinessMetricsContext as Context,type BusinessMetrics as Metrics} from './business-metrics-context';
export {useBusinessMetrics} from './business-metrics-context';
import { useAccess } from '../app/inicio/AccessControl';
import { useFinanceLedger } from './use-finance-ledger';
import { appStorage } from './local-store';
import { summarize, periods, type FinanceTransaction } from '../app/inicio/finance-model';

export const recentMonths = (count = 12) => Array.from({length:count},(_,index)=>{
 const now=new Date(), first=new Date(now.getFullYear(),now.getMonth()-count+index+1,1),last=new Date(first.getFullYear(),first.getMonth()+1,0);
 const key=(date:Date)=>date.toLocaleDateString('en-CA');
 return {name:first.toLocaleDateString('pt-BR',{month:'short'}).replace('.',''),start:key(first),end:key(last),year:first.getFullYear()};
});
export function readCollection(key:string): any[] { try { const value=JSON.parse(appStorage.getItem(key)??'[]');return Array.isArray(value)?value:[]; } catch { return []; } }
const fieldDate=(row:any)=>{if(!Array.isArray(row))return row.createdAt ?? row.date ?? row.at ?? '';try{const fields=JSON.parse(row.find((value:any)=>typeof value==='string'&&value.startsWith('__fields:'))?.slice(9)??'{}');return fields._createdAt ?? fields.Data ?? '';}catch{return '';}};
const money=(value:unknown)=>{const text=String(value??0).replace(/[^\d,.-]/g,'');return Number(text.includes(',')?text.replace(/\./g,'').replace(',','.'):text)||0;};
export function BusinessMetricsProvider({children}:{children:ReactNode}){
 const access=useAccess(),ledger=useFinanceLedger((access.allowed('Financeiro')||access.allowed('Vendas'))?access.member?.businessId:undefined);
 const [revision,changed]=useReducer(value=>value+1,0);
 useEffect(()=>{window.addEventListener('gest-data-changed',changed);window.addEventListener('gest-data-refreshed',changed);return()=>{window.removeEventListener('gest-data-changed',changed);window.removeEventListener('gest-data-refreshed',changed);};},[]);
 const value=useMemo<Metrics>(()=>{
  const transactions=ledger.transactions,months=recentMonths(),clients=readCollection('gest-clients'),stock=readCollection('gest-stock-records');
  const summary=(index:number)=>summarize(transactions,{start:months[index].start,end:months[index].end},'accrual');
  const collections:Record<string,any[]>={clientes:clients,estoque:stock,'catálogo':readCollection('gest-catalog-records'),agenda:readCollection('gest-agenda-events'),crm:readCollection('state:CRM:leads'),vendas:readCollection('state:Vendas:records'),'manutenção':readCollection('state:Manutenção:records'),atendimento:readCollection('state:Atendimento:conversations'),compras:readCollection('gest-purchase-watchlist'),equipe:access.members.filter(member=>member.active)};
  const values=(label:string)=>months.map((month,index)=>{
   const text=label.toLocaleLowerCase('pt-BR'),s=summary(index);
   if(text.startsWith('financeiro')){if(text.includes('receita'))return summarize(transactions, month, 'cash').receivedCents/100;if(text.includes('faturamento'))return s.grossCents/100;if(text.includes('lucro'))return s.profitCents/100;return (s.expensesCents+s.directCostsCents+s.feesCents+s.taxesCents)/100;}
   const group=Object.keys(collections).find(key=>text.startsWith(key));if(!group)return 0;
   if(/bom preço|economia|faixa etária|sexo|horas trabalhadas|atrasos/.test(text))return 0;
   const rows=collections[group].filter(row=>{const date=String(fieldDate(row)).slice(0,10);return date ? date>=month.start&&date<=month.end:index===months.length-1;});
   if(/valor do estoque/.test(text))return rows.reduce((total,row)=>total+money(row[5])*money(row[3]),0);
   if(/faturamento|custo|lucro/.test(text))return rows.reduce((total,row)=>total+money(row[4]),0);
   if(text.includes('a responder'))return rows.filter(row=>row.unread||row.status==='pending').length;
   return rows.length;
  });
  const rankingMap=new Map<string,number>(),sourcesMap=new Map<string,number>();
  for(const transaction of transactions){if(transaction.kind!=='income'||transaction.cancelled)continue;rankingMap.set(transaction.product??transaction.description,(rankingMap.get(transaction.product??transaction.description)??0)+1);sourcesMap.set(transaction.category,(sourcesMap.get(transaction.category)??0)+transaction.grossCents);}
  const total=[...sourcesMap.values()].reduce((a,b)=>a+b,0),colors=['#70bce5','#73c0a5','#e8b16d','#a895d8'];
  return {transactions,values,ranking:[...rankingMap].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value).slice(0,5),sources:[...sourcesMap].map(([name,value],index)=>({name,value:total?Math.round(value/total*100):0,color:colors[index%colors.length]}))};
 },[ledger.transactions,revision,access.members]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}

