'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {getSupabase} from './supabase/client';
export type AssistantStatus={enabled:boolean;timezone:string;dailyRemaining:number;monthlyRemaining:number;dailyLimit:number;monthlyLimit:number;dailyReset:string;monthlyReset:string;insight:null|{cards:Array<{title:string;detail:string;priority:string;view:string;evidence:string[]}>;generatedAt:string;stale:boolean;indicators?:Record<string,unknown>}};
type Message={id:string;question:string;answer:string;created_at:string};
export function useAssistant(business?:string,userId?:string) {
 const identity=`${business??''}:${userId??''}`;
 const [snapshot,setSnapshot]=useState<{identity:string;status:AssistantStatus|null;history:Message[]}>({identity,status:null,history:[]});
 const [failure,setFailure]=useState({identity,message:''}),[activity,setActivity]=useState({identity,busy:false});
 const setError=(message:string)=>setFailure({identity,message});const setBusy=(busy:boolean)=>setActivity({identity,busy});
 const scope=useRef(''),sending=useRef(false),request=useRef<{id:string;question:string}|null>(null);
 const load=useCallback(async()=>{
  const db=getSupabase();if(!db||!business)return;
  const {data:local,error:denied}=await db.rpc('assistant_status',{business});
  if(scope.current!==identity)return;if(denied)throw new Error('O Assistente aguarda configuração ou seu acesso não está autorizado.');
  setSnapshot(current=>({identity,status:{...local,enabled:false},history:current.identity===identity?current.history:[]}));
  const {data,error:unavailable}=await db.functions.invoke('assistant',{body:{business,action:'status'}});
  if(scope.current!==identity)return;
  if(unavailable){setFailure({identity,message:'Integração de IA aguardando configuração e ativação.'});return;}
  setSnapshot(previous=>({identity,status:data.status,history:data.status.management===false && previous.identity===identity ? previous.history : data.history??[]}));
 },[business,identity]);
 // eslint-disable-next-line react-hooks/set-state-in-effect -- External data loads update state only after awaited RPC responses.
 useEffect(()=>{scope.current=identity;sending.current=false;request.current=null;void load().catch(cause=>{if(scope.current===identity)setFailure({identity,message:cause.message});});return()=>{scope.current='';};},[load,identity]);
 const ask=async(question:string)=>{
  if(sending.current||!business||!question.trim())return false;
  sending.current=true;setBusy(true);setError('');
  if(request.current?.question!==question)request.current={id:crypto.randomUUID(),question};
  const current=request.current;
  try{
   const db=getSupabase();if(!db)throw new Error('Conecte-se ao servidor para conversar.');
   const {data,error:failed}=await db.functions.invoke('assistant',{body:{business,action:'chat',question,requestId:current.id}});
   if(scope.current!==identity)return false;
   if(failed){let message='Não foi possível consultar a IA. Verifique o histórico antes de tentar novamente.';try{const detail=await failed.context?.json();if(failed.context?.status===502||failed.context?.status===400)request.current=null;message=detail?.error??(detail?.status==='limit'?'Franquia atingida. Aguarde a renovação indicada.':message);}catch{/* Safe fallback. */}throw new Error(message);}
   if(data.status!=='succeeded'){if(data.status==='failed')request.current=null;throw new Error('Esta solicitação ainda não possui resposta. Atualize o histórico antes de repetir.');}
   // A successful provider reply must survive a failed history refresh. Otherwise
   // the form keeps its text and a second click can generate another paid reply.
   setSnapshot(previous=>({identity,status:previous.identity===identity?previous.status:null,history:[...(previous.identity===identity?previous.history:[]).filter(message=>message.id!==current.id),{id:current.id,question,answer:data.answer,created_at:new Date().toISOString()}]}));
   request.current=null;
   try{await load();}catch{if(scope.current===identity)setError('Resposta recebida e salva. Não foi possível atualizar o histórico; tente atualizar a página.');}
   return true;
  }catch(cause){if(scope.current===identity){setError(cause instanceof Error?cause.message:'Serviço indisponível.');void load().catch(()=>{});}return false;}
  finally{if(scope.current===identity){sending.current=false;setBusy(false);}}
 };
 return {status:snapshot.identity===identity?snapshot.status:null,history:snapshot.identity===identity?snapshot.history:[],error:failure.identity===identity?failure.message:'',busy:activity.identity===identity&&activity.busy,ask,refresh:load};
}
