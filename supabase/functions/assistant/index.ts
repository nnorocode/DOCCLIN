// Supabase Deno entrypoint. No browser secrets.
import {body,caller,cors,ready,rpc,service} from '../_shared/assistant-runtime.ts';
import {generateAnswer} from '../_shared/assistant-provider.ts';
Deno.serve(async(request:Request)=>{
 let headers;try{headers=cors(request);}catch{return new Response(null,{status:403});}
 const send=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='POST')return send({error:'Método inválido.'},405);
 let db;let business;let requestId;let reserved=false;let lastUsage={};
 try{
  const token=request.headers.get('authorization')??'';if(!token.startsWith('Bearer '))return send({error:'Entre novamente.'},401);
  const user=caller(token);const {data:{user:actor},error}=await user.auth.getUser();if(error||!actor)return send({error:'Entre novamente.'},401);
  const input=await body(request);business=input.business;requestId=input.requestId;
  if(typeof business!=='string'||! /^[0-9a-f-]{36}$/i.test(business))return send({error:'Empresa inválida.'},400);
  const {data:status,error:denied}=await user.rpc('assistant_status',{business});if(denied)return send({error:'Seu acesso ao Assistente não está disponível.'},403);
  if(input.action==='status'){
   const {data:history,error:historyError}=await user.from('assistant_requests').select('id,question,answer,status,created_at').eq('business_id',business).eq('actor_id',actor.id).eq('kind','chat').eq('status','succeeded').order('created_at',{ascending:false}).limit(20);
   if(historyError)throw new Error('database');return send({status:{...status,enabled:status.enabled&&ready()},history:(history??[]).reverse()});
  }
  if(input.action!=='chat')return send({error:'Ação inválida.'},400);
  if(!ready()||!status.enabled)return send({error:'A IA aguarda configuração e ativação. Nenhuma pergunta foi descontada.'},503);
  if(typeof requestId!=='string'||! /^[0-9a-f-]{36}$/i.test(requestId)||typeof input.question!=='string')return send({error:'Pergunta inválida.'},400);
  const {data:reservation,error:invalid}=await user.rpc('reserve_assistant_question',{business,request_id:requestId,question:input.question});
  if(invalid)return send({error:'Pergunta não autorizada. Use até 2.000 caracteres, sem dados pessoais ou clínicos.'},400);
  if(!reservation.reserved)return send(reservation,reservation.status==='limit'?429:reservation.status==='running'?409:200);
  reserved=true;db=service();const context=reservation.management===true
    ? await rpc(db,'assistant_context',{business})
    : {operations:reservation.operations??{},limitations:['Acesso restrito aos totais listados. Não infira dados ausentes nem indicadores financeiros.']};
  const answer=await generateAnswer(Deno.env.get('OPENAI_API_KEY')!,'chat',context,input.question);
  lastUsage=answer.usage;
  await rpc(db,'finish_assistant_request',{business,request_id:requestId,attempt_number:1,result:answer.result,usage:answer.usage,error_code:answer.error});reserved=false;
  if(answer.error)return send({error:'Não foi possível responder agora. A pergunta não foi descontada.'},502);
  return send({status:'succeeded',...answer.result});
 }catch{
  if(reserved){try{await rpc(db??service(),'finish_assistant_request',{business,request_id:requestId,attempt_number:1,result:{},usage:lastUsage,error_code:'execution_failure'});}catch{/* Lease expiry releases the reservation; never retry the provider here. */}}
  return send({error:'Serviço temporariamente indisponível. Atualize para verificar o resultado antes de tentar novamente.'},503);
 }
});
