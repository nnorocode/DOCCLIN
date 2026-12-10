import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';import ts from 'typescript';
const business='40000000-0000-0000-0000-000000000001',requestId='40000000-0000-0000-0000-000000000003';
function fixture(options={}){
 let handler;const calls=[],finished=[],logs=[];
 const user={auth:{getUser:async()=>({data:{user:options.loggedOut?null:{id:'actor'}},error:null})},rpc:async(name)=>{
  calls.push(name);if(name==='assistant_status')return {data:{enabled:true},error:options.denied?{}:null};
  return {data:options.reservation??{reserved:true},error:null};
 }};
 const rpc=async(db,name,args)=>{calls.push(name);if(name==='assistant_context')return {finance:{revenueCents:100}};if(name==='finish_assistant_request'){finished.push(args);if(options.persistFailure&&finished.length===1)throw new Error('private database detail');}return null;};
 const context={Deno:{serve:fn=>{handler=fn;},env:{get:name=>name==='OPENAI_API_KEY'?'fake':undefined}},Request,Response,JSON,console:{warn:message=>logs.push(message)},body:async request=>request.json(),caller:()=>user,cors:()=>({'Content-Type':'application/json'}),ready:()=>!options.notReady,rpc,service:()=>({}),generateAnswer:async()=>{calls.push('provider');return {result:options.providerFailure?{}:{answer:'Resposta controlada.'},usage:{input_tokens:100,output_tokens:20},error:options.providerFailure?'provider_unavailable':null};}};
 vm.createContext(context);const source=readFileSync(new URL('../supabase/functions/assistant/index.ts',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'');vm.runInContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText,context);
 return {calls,finished,logs,invoke:(input={},token=true)=>handler(new Request('https://example.invalid',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer fake'}:{})},body:JSON.stringify({business,requestId,question:'Como estão as receitas?',action:'chat',...input})}))};
}
test('missing identity, denied role, missing credentials and exhausted quotas never invoke provider',async()=>{
 for(const [options,status] of [[{loggedOut:true},401],[{denied:true},403],[{notReady:true},503],[{reservation:{reserved:false,status:'limit'}},429]]){const f=fixture(options);assert.equal((await f.invoke()).status,status);assert.ok(!f.calls.includes('provider'));}
 const f=fixture();assert.equal((await f.invoke({},false)).status,401);assert.equal(f.calls.length,0);
});
test('duplicate completed request returns original answer without another generation',async()=>{const f=fixture({reservation:{reserved:false,status:'succeeded',answer:'Original'}});const response=await f.invoke();assert.equal((await response.json()).answer,'Original');assert.ok(!f.calls.includes('provider'));});
test('technical provider failure records returned usage and releases reservation',async()=>{const f=fixture({providerFailure:true});assert.equal((await f.invoke()).status,502);assert.equal(f.finished[0].usage.input_tokens,100);assert.equal(f.finished[0].error_code,'provider_unavailable');});
test('persistence fallback preserves known usage and never repeats generation or exposes details',async()=>{const f=fixture({persistFailure:true});const response=await f.invoke();assert.equal(response.status,503);assert.equal(f.calls.filter(name=>name==='provider').length,1);assert.equal(f.finished.length,2);assert.equal(f.finished[1].usage.input_tokens,100);assert.ok(!(await response.text()).includes('private'));});
