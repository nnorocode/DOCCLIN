// Scheduled endpoint authenticates its own secret, never a browser key.
import {ready,rpc,secretMatches,service} from '../_shared/assistant-runtime.ts';
import {generateAnswer} from '../_shared/assistant-provider.ts';
Deno.serve(async(request:Request)=>{
 const secret=Deno.env.get('ASSISTANT_WORKER_SECRET')??'';
 if(request.method!=='POST'||secret.length<32||!await secretMatches(request.headers.get('x-assistant-secret')??'',secret))return new Response(null,{status:401});
 if(!ready())return new Response(null,{status:503});
 try{
  const db=service(),jobs=await rpc(db,'claim_assistant_jobs',{});
  for(const job of jobs??[]){let answer;let context={};try{context=await rpc(db,'assistant_context',{business:job.business_id});answer=await generateAnswer(Deno.env.get('OPENAI_API_KEY')!,'insight',context);}catch{answer={result:{},usage:{},error:'context_failure'};}
   const completion={business:job.business_id,request_id:job.id,attempt_number:job.attempt,result:{...answer.result,indicators:context},usage:answer.usage,error_code:answer.error};
   try{await rpc(db,'finish_assistant_request',completion);}catch{try{await rpc(db,'finish_assistant_request',completion);}catch{console.warn(JSON.stringify({event:'assistant_usage_unpersisted',kind:'insight',input_tokens:answer.usage.input_tokens??null,output_tokens:answer.usage.output_tokens??null}));throw new Error('persistence');}}
  }return Response.json({processed:jobs?.length??0});
 }catch{return new Response(null,{status:503});}
});
