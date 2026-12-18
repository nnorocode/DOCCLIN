import {body,caller,cors,rpc,service,secretMatches} from '../_shared/assistant-runtime.ts';
import {automationCandidates,automationKinds,catalogTemplate,clinicDate,deliveryEnabled,eligibleReminders,linkScope,meta,normalizeClinicPhone,reminderTemplate,sendClinicMessage,shiftClinicDate,tokenCipher,type ClinicLink} from '../_shared/clinic-whatsapp.ts';

const env=(name:string)=>Deno.env.get(name)??'';
const numeric=(value:unknown): value is string=>typeof value==='string'&&/^[0-9]{5,30}$/.test(value);
const columns='business_id,account_id,phone_id,display_phone,token_encrypted,dry_run,reminder_template';
const appRule='state:Atendimento:message-automation-settings';
type Database=ReturnType<typeof service>;
const catalogFields='name,title,body,requested_category,provider_category,status';
const catalogActions=['catalog-list','catalog-submit','catalog-refresh'];
const automationTitles={
  reservation:'Pré-reserva',appointmentConfirmed:'Confirmação',aftercare:'Pós-atendimento',
  return:'Retorno',birthday:'Aniversário',billingDue:'Cobrança',
};
const customKinds=['confirmation',...automationKinds] as const;
const customFields='id,title,trigger_kind,days,template_name,enabled';
const customActions=['custom-list','custom-save','custom-toggle','custom-preview'];
type CustomRule={id:string;title:string;trigger_kind:typeof customKinds[number];days:number;template_name:string;enabled:boolean};
type TemplateRow={name:string;title:string;body:string;requested_category:string;status:string};

async function customTemplates(db:Database,link:ClinicLink) {
  const rows=await db.from('clinic_whatsapp_templates').select(catalogFields)
    .match({business_id:link.business_id,account_id:link.account_id})
    .eq('status',link.dry_run?'SIMULATED':'APPROVED').order('title');
  if(rows.error)throw new Error('database');
  return (rows.data??[]) as TemplateRow[];
}

function templateSupportsTrigger(model:TemplateRow,kind:CustomRule['trigger_kind']) {
  const usesTime=model.body.includes('{hora}');
  return (!usesTime||['reservation','confirmation','appointmentConfirmed'].includes(kind))
    && (kind==='birthday'?model.requested_category==='MARKETING':model.requested_category==='UTILITY');
}

async function runCustomAutomations(db:Database,link:ClinicLink,rules:CustomRule[],preview=false) {
  if(!rules.length)return {count:0,failed:0};
  const timezone=env('CLINIC_WHATSAPP_TIMEZONE')||'America/Sao_Paulo';
  const now=new Date(),today=clinicDate(timezone,now),max=Math.max(...rules.map(rule=>rule.days));
  const inputs=await rpc(db,'clinic_whatsapp_automation_inputs',{business:link.business_id,first_day:shiftClinicDate(today,-max),last_day:shiftClinicDate(today,max)});
  const agenda=rules.some(rule=>rule.trigger_kind==='confirmation')?
    await rpc(db,'clinic_whatsapp_reminder_inputs',{business:link.business_id}):[];
  const appointments=JSON.parse(agenda?.find((row:{state_key:string})=>row.state_key==='gest-agenda-events')?.value??'[]');
  const models=await customTemplates(db,link);
  const token=preview?null:await tokenCipher(link.token_encrypted,linkScope(link),true);
  let count=0,failed=0;
  const approvals=new Map<string,boolean>();
  for(const rule of rules){
    const model=models.find(row=>row.name===rule.template_name);
    if(!model||!templateSupportsTrigger(model,rule.trigger_kind))continue;
    const candidates=rule.trigger_kind==='confirmation'
      ? eligibleReminders(timezone,now,{enabled:true,days:rule.days,text:model.body},appointments,inputs.patients.map((p:object)=>({...p,whatsappReminderOptIn:true})),preview)
      : automationCandidates(timezone,now,rule.trigger_kind,rule.days,inputs,preview);
    if(!candidates.length)continue;
    const spec=await catalogTemplate(model.title,model.body,model.requested_category,link.business_id);
    if(!spec||spec.name!==model.name)continue;
    if(token&&!approvals.has(spec.name)){
      try {
        const listing=await meta(link.account_id+'/message_templates',token,undefined,new URLSearchParams({name:spec.name,fields:'name,language,status,category,components'}));
        approvals.set(spec.name,Boolean(listing.data?.some((row:any)=>row.name===spec.name&&row.language==='pt_BR'&&row.status==='APPROVED'&&row.category===spec.category&&row.components?.length===1&&row.components[0]?.type==='BODY'&&row.components[0].text===spec.body)));
      } catch {failed++;continue;}
    }
    if(token&&!approvals.get(spec.name))continue;
    const fields=Array.from(spec.text.matchAll(/\{(nome|data|hora)\}/g),match=>match[1] as 'nome'|'data'|'hora');
    for(const candidate of candidates){
      const parameters=fields.map(key=>({type:'text',text:candidate.values[key]}));
      if(parameters.some(parameter=>!parameter.text))continue;
      const message=spec.text.replace(/\{(nome|data|hora)\}/g,(_,key:keyof typeof candidate.values)=>candidate.values[key]);
      const status=await sendClinicMessage(db,link,candidate.recipient,'custom:'+rule.id+':'+candidate.requestKey,message,{
        type:'template',template:{name:spec.name,language:{code:'pt_BR'},...(parameters.length?{components:[{type:'body',parameters}]}:{})},
      });
      if(status==='simulated'||status==='accepted')count++;
      if(status==='failed'||status==='processing')failed++;
    }
  }
  return {count,failed};
}

async function runAutomations(db:Database,link:ClinicLink,previewKind?:string) {
  const settings=await rpc(db,'clinic_whatsapp_reminder_inputs',{business:link.business_id});
  const row=settings?.find((entry:{state_key:string})=>entry.state_key===appRule);
  const rules=JSON.parse(row?.value??'[]');
  if(!Array.isArray(rules))return {count:0,failed:0};
  const active=automationKinds.flatMap(kind=>{
    const rule=rules.find(row=>row?.id===kind);
    return rule?.enabled===true&&Number.isInteger(rule.days)&&rule.days>=0&&rule.days<=365&&(!previewKind||kind===previewKind)?[{kind,rule}]:[];
  });
  if(!active.length)return {count:0,failed:0};
  const timezone=env('CLINIC_WHATSAPP_TIMEZONE')||'America/Sao_Paulo';
  const now=new Date(), today=clinicDate(timezone,now), max=Math.max(...active.map(({rule})=>rule.days));
  const inputs=await rpc(db,'clinic_whatsapp_automation_inputs',{business:link.business_id,first_day:shiftClinicDate(today,-max),last_day:shiftClinicDate(today,max)});
  const token=previewKind?null:await tokenCipher(link.token_encrypted,linkScope(link),true);
  let count=0,failed=0;
  for(const {kind,rule} of active) {
    const candidates=automationCandidates(timezone,now,kind,rule.days,inputs,Boolean(previewKind));
    if(!candidates.length)continue;
    const category=kind==='birthday'?'MARKETING':'UTILITY';
    const spec=await catalogTemplate('Automação · '+automationTitles[kind],rule.text,category,link.business_id);
    if(!spec)continue;
    if(token) {
      try {
        const listing=await meta(link.account_id+'/message_templates',token,undefined,new URLSearchParams({name:spec.name,fields:'name,language,status,category'}));
        if(!listing.data?.some((row:any)=>row.name===spec.name&&row.language==='pt_BR'&&row.status==='APPROVED'&&row.category===category))continue;
      } catch {failed++;continue;}
    } else {
      const saved=await db.from('clinic_whatsapp_templates').select('name').eq('business_id',link.business_id).eq('account_id',link.account_id).eq('name',spec.name).eq('status','SIMULATED').maybeSingle();
      if(saved.error)throw new Error('database');
      if(!saved.data)continue;
    }
    const variables=Array.from(spec.text.matchAll(/\{(nome|data|hora)\}/g),match=>match[1] as 'nome'|'data'|'hora');
    for(const candidate of candidates) {
      const parameters=variables.map(key=>({type:'text',text:candidate.values[key]}));
      if(parameters.some(parameter=>!parameter.text))continue;
      const text=spec.text.replace(/\{(nome|data|hora)\}/g,(_,key:keyof typeof candidate.values)=>candidate.values[key]);
      const result=await sendClinicMessage(db,link,candidate.recipient,candidate.requestKey,text,{
        type:'template',template:{name:spec.name,language:{code:'pt_BR'},...(parameters.length?{components:[{type:'body',parameters}]}:{})},
      });
      if(result==='simulated'||result==='accepted')count++;
      if(result==='failed'||result==='processing')failed++;
    }
  }
  return {count,failed};
}

async function runReminders(db:Database, link:ClinicLink, preview=false) {
  const keys=['gest-agenda-events','gest-clients',appRule];
  const data=await rpc(db,'clinic_whatsapp_reminder_inputs',{business:link.business_id});
  const saved=Object.fromEntries((data??[]).map((row:{state_key:string;value:string|null})=>[row.state_key,JSON.parse(row.value??'[]')]));
  const rule=Array.isArray(saved[appRule])?saved[appRule].find((row:any)=>row?.id==='confirmation'):null;
  const spec=await reminderTemplate(rule?.text);
  if(!spec||link.reminder_template!==spec.name)return {count:0,failed:0};
  if(!preview&&deliveryEnabled(link)) {
    const token=await tokenCipher(link.token_encrypted,linkScope(link),true);
    const query=new URLSearchParams({name:spec.name,fields:'name,status,language,category'});
    const existing=await meta(link.account_id+'/message_templates',token,undefined,query);
    if(!existing.data?.some((row:any)=>row.name===spec.name&&row.status==='APPROVED'&&row.language==='pt_BR'&&row.category==='UTILITY'))return {count:0,failed:0};
  }
  const candidates=eligibleReminders(env('CLINIC_WHATSAPP_TIMEZONE')||'America/Sao_Paulo',new Date(),rule,saved[keys[0]]??[],saved[keys[1]]??[]);
  let count=0,failed=0;
  for(const {recipient,values,requestKey} of candidates) {
    const text=rule.text.replace(/\{(nome|data|hora)\}/g,(_:string,key:keyof typeof values)=>values[key]);
    const result=await sendClinicMessage(db,preview?{...link,dry_run:true}:link,recipient,requestKey,text,{
      type:'template',template:{name:spec.name,language:{code:'pt_BR'},components:[{type:'body',parameters:spec.variables.map(key=>({type:'text',text:values[key]}))}]},
    });
    if(result==='simulated'||result==='accepted')count++;
    if(result==='failed'||result==='processing')failed++;
  }
  return {count,failed};
}

// Use the linked account's approved text templates and recheck approval on send.
async function approvedTemplates(link:ClinicLink,name?:string){
  const grant=await tokenCipher(link.token_encrypted,linkScope(link),true);
  const params=new URLSearchParams({fields:'name,language,status,components,parameter_format',status:'APPROVED',limit:'100'});
  if(name)params.set('name',name);
  const templates=[];
  for(let page=0;page<10;page++){
    const result=await meta(link.account_id+'/message_templates',grant,undefined,params);
    for(const row of result.data??[]){
      if(row.status!=='APPROVED'||typeof row.name!=='string'||typeof row.language!=='string'||!Array.isArray(row.components))continue;
      const body=row.components.find((part:any)=>part.type==='BODY')?.text;
      if(typeof body!=='string'||!body.trim())continue;
      // Media headers and dynamic buttons require additional send parameters.
      if(row.components.some((part:any)=>part.type==='HEADER'&&(part.format!=='TEXT'||part.text?.includes('{{'))||part.type==='BUTTONS'&&part.buttons?.some((button:any)=>!['URL','PHONE_NUMBER','QUICK_REPLY'].includes(button.type)||button.url?.includes('{{'))))continue;
      const variables=[...new Set(Array.from(body.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g),match=>match[1]))];
      templates.push({name:row.name,language:row.language,body,variables,named:row.parameter_format==='NAMED'||variables.some(key=>!/^[0-9]+$/.test(key))});
    }
    const after=result.paging?.cursors?.after;
    if(!result.paging?.next||typeof after!=='string')break;
    params.set('after',after);
  }
  return templates;
}

Deno.serve(async request=>{
  let headers;
  try {headers=cors(request);} catch {return new Response(null,{status:403});}
  const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply({error:'Método inválido.'},405);
  try {
    const input=await body(request);
    const db=service();
    if(input.action==='run-reminders') {
      const configured=env('CLINIC_WHATSAPP_WORKER_SECRET');
      if(request.headers.has('origin')||!configured||!await secretMatches(request.headers.get('authorization')??'','Bearer '+configured))return reply({error:'Acesso negado.'},403);
      let cursor='',failed=0,count=0;
      while(true) {
        let query=db.from('clinic_whatsapp_connections').select(columns).eq('dry_run',false).order('business_id').limit(25);
        if(cursor)query=query.gt('business_id',cursor);
        const {data,error}=await query;
        if(error)throw new Error('database');
        if(!data?.length)break;
        for(const link of data as ClinicLink[]) {
          cursor=link.business_id;
          if(!deliveryEnabled(link))continue;
          try {const result=await runReminders(db,link);count+=result.count;failed+=result.failed;}catch{failed++;}
          try {const result=await runAutomations(db,link);count+=result.count;failed+=result.failed;}catch{failed++;}
          try {
            const custom=await db.from('clinic_whatsapp_custom_automations').select(customFields)
              .match({business_id:link.business_id,account_id:link.account_id,enabled:true});
            if(custom.error)throw new Error('database');
            const result=await runCustomAutomations(db,link,custom.data as CustomRule[]);
            count+=result.count;failed+=result.failed;
          } catch {failed++;}
        }
      }
      return reply({count,failed});
    }
    const token=request.headers.get('authorization')??'';
    if(!token.startsWith('Bearer '))return reply({error:'Entre novamente.'},401);
    const user=caller(token);
    const {data:{user:actor},error:invalid}=await user.auth.getUser();
    if(invalid||!actor)return reply({error:'Entre novamente.'},401);
    const business=input.business;
    if(typeof business!=='string'||! /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(business))return reply({error:'Empresa inválida.'},400);
    const membership=await user.from('business_members').select('id,role').eq('business_id',business).eq('user_id',actor.id).eq('active',true).maybeSingle();
    if(membership.error)throw new Error('database');
    const member=membership.data;
    if(!member)return reply({error:'Acesso negado.'},403);
    const admin=member.role==='owner'||member.role==='admin';
    if(['connect','unlink','template','preview','automation-preview','automation-template','registration-status','register',...catalogActions,...customActions].includes(input.action)&&!admin)return reply({error:'Somente a direção e a administração podem gerenciar a integração.'},403);
    if(!admin) {
      const permission=await user.from('module_permissions').select('allowed').eq('business_id',business).eq('member_id',member.id).eq('module','support').maybeSingle();
      if(permission.error)throw new Error('database');
      if(!permission.data?.allowed)return reply({error:'Sem acesso a Mensagens.'},403);
    }
    const result=await db.from('clinic_whatsapp_connections').select(columns).eq('business_id',business).maybeSingle();
    if(result.error)throw new Error('database');
    const link=result.data as ClinicLink|null;
    const config={appId:env('META_APP_ID'),configId:env('META_WHATSAPP_CONFIG_ID'),version:env('META_GRAPH_VERSION')||'v26.0'};
    const platformPhone=env('META_PLATFORM_PHONE_ID'),platformAccount=env('META_PLATFORM_WABA_ID');
    const ready=numeric(config.appId)&&numeric(config.configId)&&numeric(platformPhone)&&numeric(platformAccount)&&Boolean(env('META_APP_SECRET')&&env('CLINIC_WHATSAPP_ENCRYPTION_KEY'));
    // Restrict reply simulation to the existing DOCCLIN Testes fixture and its test number.
    const canSimulateReply=Boolean(link?.dry_run&&business==='8ef4b6a8-a7ed-41fa-8ffc-e8ebb86b024f'&&link.phone_id==='1442208502317831');
    const readPhoneStatus=async(connection:ClinicLink)=>{
      const grant=await tokenCipher(connection.token_encrypted,linkScope(connection),true);
      const phone=await meta(connection.phone_id,grant,undefined,new URLSearchParams({fields:'status'}));
      return typeof phone.status==='string' ? phone.status.toUpperCase() : 'UNKNOWN';
    };
    if(input.action==='status')return reply({phone:link?.display_phone??null,simulated:!link||!deliveryEnabled(link),template:link?.reminder_template??null,signup:admin&&ready?config:null});
    if(input.action==='conversation-status'){
      const connected=link ? await readPhoneStatus(link).then(status=>status==='CONNECTED').catch(()=>null) : false;
      return reply({phone:link?.display_phone??null,connected,replyMode:connected?(canSimulateReply?'simulation':link&&deliveryEnabled(link)?'live':'disabled'):'disabled'});
    }
    if(input.action==='connect') {
      if(link)return reply({error:'Desconecte o número atual antes de vincular outro.'},409);
      if(!ready)return reply({error:'A conexão com a Meta ainda aguarda configuração.'},503);
      const {accountId,phoneId,code}=input;
      if(!numeric(accountId)||!numeric(phoneId)||typeof code!=='string'||!code||code.length>3000||accountId===platformAccount||phoneId===platformPhone)return reply({error:'Use uma conta e um número próprios da clínica.'},400);
      const exchange=await meta('oauth/access_token',null,undefined,new URLSearchParams({client_id:config.appId,client_secret:env('META_APP_SECRET'),code}));
      if(typeof exchange.access_token!=='string'||!exchange.access_token)throw new Error('authorization');
      const grant=exchange.access_token;
      const phones=await meta(accountId+'/phone_numbers',grant,undefined,new URLSearchParams({fields:'id,display_phone_number',limit:'100'}));
      const phone=phones.data?.find((row:any)=>row.id===phoneId&&typeof row.display_phone_number==='string');
      if(!phone)return reply({error:'O número não pertence à conta autorizada.'},400);
      const candidate:ClinicLink={business_id:business,account_id:accountId,phone_id:phoneId,display_phone:phone.display_phone_number,dry_run:true,token_encrypted:'',reminder_template:null};
      candidate.token_encrypted=await tokenCipher(grant,linkScope(candidate));
      await meta(accountId+'/subscribed_apps',grant,{});
      const created=await db.from('clinic_whatsapp_connections').insert(candidate);
      if(created.error?.code==='23505')return reply({error:'Esse número já está vinculado ou esta clínica já possui uma conexão.'},409);
      if(created.error)throw new Error('database');
      return reply({connected:true});
    }
    if(!link)return reply({error:'Conecte primeiro o WhatsApp da clínica.'},409);
    if(customActions.includes(input.action)){
      if(link.account_id===platformAccount||link.phone_id===platformPhone)return reply({error:'Use somente a conta de WhatsApp da clínica.'},403);
      const scope={business_id:business,account_id:link.account_id};
      const storage=db.from('clinic_whatsapp_custom_automations');
      if(input.action==='custom-list'){
        const rows=await storage.select(customFields).match(scope).order('created_at');
        if(rows.error)throw new Error('database');
        const templates=(await customTemplates(db,link)).map(model=>({name:model.name,title:model.title,
          triggers:customKinds.filter(kind=>templateSupportsTrigger(model,kind))}));
        return reply({rules:rows.data,templates,simulated:link.dry_run});
      }
      if(input.action==='custom-save'){
        const trigger=customKinds.find(kind=>kind===input.trigger);
        const title=typeof input.title==='string'?input.title.trim():'';
        if(!trigger||title.length<3||title.length>80||!Number.isInteger(input.days)||input.days<0||input.days>365)
          return reply({error:'Informe o nome, o gatilho e um prazo entre 0 e 365 dias.'},400);
        const model=(await customTemplates(db,link)).find(row=>row.name===input.template);
        if(!model||!templateSupportsTrigger(model,trigger))return reply({error:'Escolha um modelo disponível e compatível com o gatilho.'},400);
        const saved=await storage.insert({...scope,title,trigger_kind:trigger,days:input.days,template_name:model.name})
          .select(customFields).single();
        if(saved.error?.code==='23505')return reply({error:'Já existe uma automação com esse gatilho, prazo e modelo.'},409);
        if(saved.error)throw new Error('database');
        return reply({rule:saved.data});
      }
      if(typeof input.id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.id))return reply({error:'Automação inválida.'},400);
      const key={...scope,id:input.id};
      if(input.action==='custom-toggle'){
        if(typeof input.enabled!=='boolean')return reply({error:'Estado inválido.'},400);
        const saved=await storage.update({enabled:input.enabled}).match(key).select(customFields).maybeSingle();
        if(saved.error)throw new Error('database');
        return saved.data?reply({rule:saved.data}):reply({error:'Automação não encontrada.'},404);
      }
      if(!link.dry_run)return reply({error:'Simulação disponível somente em modo de teste.'},403);
      const row=await storage.select(customFields).match(key).maybeSingle();
      if(row.error)throw new Error('database');
      if(!row.data)return reply({error:'Automação não encontrada.'},404);
      return reply(await runCustomAutomations(db,link,[row.data as CustomRule],true));
    }
    if(input.action==='automation-preview'||input.action==='automation-template') {
      const kind=automationKinds.find(rule=>rule===input.rule);
      if(!kind)return reply({error:'Regra inválida.'},400);
      if(input.action==='automation-preview') {
        if(!link.dry_run)return reply({error:'Simulação disponível somente em modo de teste.'},403);
        return reply(await runAutomations(db,link,kind));
      }
      input.action='catalog-submit';
      input.title='Automação · '+automationTitles[kind];
      input.category=kind==='birthday'?'MARKETING':'UTILITY';
    }
    if(catalogActions.includes(input.action)) {
      if(link.phone_id===platformPhone||link.account_id===platformAccount)return reply({error:'Use somente a conta de WhatsApp da clínica.'},403);
      const scope={business_id:business,account_id:link.account_id};
      const storage=db.from('clinic_whatsapp_templates');
      if(input.action==='catalog-list') {
        const rows=await storage.select(catalogFields).match(scope).order('updated_at',{ascending:false}).order('name');
        if(rows.error)throw new Error('database');
        return reply({models:rows.data,simulated:link.dry_run});
      }
      const spec=input.action==='catalog-submit' ? await catalogTemplate(input.title,input.text,input.category,business) : null;
      if(input.action==='catalog-submit'&&!spec)return reply({error:'Informe um nome de 3 a 80 caracteres e texto de até 1.024 caracteres. Use apenas {nome}, {data} e {hora} como variáveis e coloque texto antes e depois delas.'},400);
      const name=spec?.name??input.name;
      if(typeof name!=='string'||!/^docclin_[a-z0-9_]{1,80}$/.test(name))return reply({error:'Modelo inválido.'},400);
      const key={...scope,name};
      const save=async(status:string,category:string|null)=>{
        const saved=await storage.update({status,provider_category:category,updated_at:new Date().toISOString()}).match(key).select(catalogFields).single();
        if(saved.error)throw new Error('database');
        return saved.data;
      };
      if(spec) {
        const draft=await storage.upsert({...key,title:spec.title,body:spec.text,requested_category:spec.category},{onConflict:'business_id,account_id,name',ignoreDuplicates:true});
        if(draft.error)throw new Error('database');
      }
      const entry=await storage.select(catalogFields).match(key).maybeSingle();
      if(entry.error)throw new Error('database');
      if(!entry.data)return reply({error:'Modelo não encontrado.'},404);
      if(link.dry_run) {
        return reply({model:spec&&entry.data.status==='DRAFT'?await save('SIMULATED',null):entry.data});
      }
      if(spec) {
        const cutoff=new Date(Date.now()-30000).toISOString();
        const claim=await storage.update({status:'SUBMITTING',updated_at:new Date().toISOString()}).match(key)
          .or('status.in.(DRAFT,SIMULATED,SUBMISSION_ERROR),and(status.eq.SUBMITTING,updated_at.lt.'+cutoff+')').select('name');
        if(claim.error)throw new Error('database');
        if(!claim.data?.length)return reply({model:entry.data});
      }
      try {
        const grant=await tokenCipher(link.token_encrypted,linkScope(link),true);
        const path=link.account_id+'/message_templates';
        const listing=await meta(path,grant,undefined,new URLSearchParams({name,fields:'name,language,status,category'}));
        let review=listing.data?.find((row:any)=>row.name===name&&row.language==='pt_BR');
        if(!review&&spec) {
          const component={type:'BODY',text:spec.body,...(spec.examples.length?{example:{body_text:[spec.examples]}}:{})};
          review=await meta(path,grant,{name,language:'pt_BR',category:spec.category,components:[component]});
        }
        if(!review) {
          const status=entry.data.status;
          const submitted=!['DRAFT','SIMULATED','SUBMISSION_ERROR','SUBMITTING'].includes(status);
          return reply({model:submitted?await save('UNAVAILABLE',entry.data.provider_category):entry.data});
        }
        return reply({model:await save(String(review.status??'PENDING'),typeof review.category==='string'?review.category:null)});
      } catch (error) {
        if(spec)await save('SUBMISSION_ERROR',null);
        const rejected=error instanceof Error&&error.name==='MetaRejected';
        return reply({error:rejected?'A Meta recusou a operação. Confira o texto, a categoria e as permissões da conta.':'A Meta não confirmou a operação. Atualize o status antes de tentar novamente.'},rejected?422:503);
      }
    }
    if(input.action==='registration-status'||input.action==='register') {
      if(link.phone_id===platformPhone||link.account_id===platformAccount)return reply({error:'Use somente o número da clínica.'},403);
      if(input.action==='register'&&(typeof input.pin!=='string'||!/^\d{6}$/.test(input.pin)))return reply({error:'Informe um PIN de seis dígitos.'},400);
      const grant=await tokenCipher(link.token_encrypted,linkScope(link),true);
      const status=await readPhoneStatus(link);
      if(input.action==='registration-status'||status==='CONNECTED')return reply({status});
      if(!['PENDING','UNREGISTERED'].includes(status))return reply({error:'A Meta retornou o status '+status+'. Confira os detalhes no Gerenciador do WhatsApp antes de tentar registrar.'},409);
      try {
        const registration=await meta(link.phone_id+'/register',grant,{messaging_product:'whatsapp',pin:input.pin});
        if(registration.success!==true)return reply({error:'A Meta ainda não confirmou o registro. Atualize o status antes de tentar novamente.'},502);
      } catch (error) {
        if(error instanceof Error && error.name==='MetaRejected')return reply({error:'A Meta recusou o registro. Confira o PIN e as pendências do número no Gerenciador do WhatsApp.'},409);
        throw error;
      }
      const verified=await readPhoneStatus(link).catch(()=> 'UNKNOWN');
      return reply({status:verified,registrationAccepted:true});
    }
    if(input.action==='unlink') {
      const removed=await db.from('clinic_whatsapp_connections').delete().eq('business_id',business).eq('phone_id',link.phone_id);
      if(removed.error)throw new Error('database');
      return reply({disconnected:true});
    }
    if(input.action==='threads')return reply({threads:await rpc(db,'clinic_whatsapp_threads',{business,sender:link.phone_id})});
    if(input.action==='template') {
      const spec=await reminderTemplate(input.text);
      if(!spec)return reply({error:'Use o campo {data} e escreva texto no início e no fim da mensagem.'},400);
      let status='SIMULATED';
      if(deliveryEnabled(link)) {
        const grant=await tokenCipher(link.token_encrypted,linkScope(link),true);
        const existing=await meta(link.account_id+'/message_templates',grant,undefined,new URLSearchParams({name:spec.name,fields:'name,status,language'}));
        const found=existing.data?.find((row:any)=>row.name===spec.name&&row.language==='pt_BR');
        const review=found??await meta(link.account_id+'/message_templates',grant,{name:spec.name,language:'pt_BR',category:'UTILITY',components:[{type:'BODY',text:spec.body,example:{body_text:[spec.examples]}}]});
        status=String(review.status??'PENDING');
      }
      const saved=await db.from('clinic_whatsapp_connections').update({reminder_template:spec.name}).eq('business_id',business).eq('phone_id',link.phone_id);
      if(saved.error)throw new Error('database');
      return reply({status});
    }
    if(input.action==='preview') {
      if(deliveryEnabled(link))return reply({error:'Simulação disponível somente em modo de teste.'},403);
      return reply(await runReminders(db,link,true));
    }
    const recipient=normalizeClinicPhone(typeof input.recipient==='string'&&input.recipient ? '+'+input.recipient : '');
    if(!recipient&&input.action!=='reply-templates')return reply({error:'Conversa inválida.'},400);
    const messages=()=>db.from('clinic_whatsapp_messages').select('id,body,direction,status,occurred_at').eq('business_id',business).eq('phone_id',link.phone_id).eq('recipient',recipient);
    const windowOpen=async()=>{
      const recent=await messages().eq('direction','inbound').gt('occurred_at',new Date(Date.now()-86400000).toISOString()).limit(1);
      if(recent.error)throw new Error('database');
      return Boolean(recent.data?.length);
    };
    if(input.action==='history') {
      const rows=await messages().order('occurred_at',{ascending:false}).order('id',{ascending:false}).limit(100);
      if(rows.error)throw new Error('database');
      return reply({messages:(rows.data??[]).reverse(),windowOpen:await windowOpen()});
    }
    if(!['reply','reply-templates','reply-template'].includes(input.action))return reply({error:'Ação inválida.'},400);
    const live=deliveryEnabled(link);
    if(!live&&!canSimulateReply)return reply({error:'O envio ainda não está disponível. Confira Configurações → Integrações.'},409);
    const conversationTemplates=async(name?:string)=>{
      if(live)return await approvedTemplates(link,name);
      let query=db.from('clinic_whatsapp_templates').select('name,title,body,requested_category')
        .eq('business_id',business).eq('account_id',link.account_id).eq('status','SIMULATED');
      if(name)query=query.eq('name',name);
      const result=await query.order('name').limit(100);
      if(result.error)throw new Error('database');
      const models=[];
      for(const row of result.data??[]){
        const spec=await catalogTemplate(row.title,row.body,row.requested_category,business);
        if(spec&&spec.name===row.name)models.push({name:row.name,title:row.title,language:'pt_BR',body:spec.body,variables:spec.examples.map((_,i)=>String(i+1)),named:false});
      }
      return models;
    };
    if(input.action==='reply-templates')return reply({templates:await conversationTemplates()});
    if(typeof input.requestId!=='string'||! /^[a-f0-9-]{36}$/i.test(input.requestId))return reply({error:'Mensagem inválida.'},400);
    if(input.mode!==(live?'live':'simulation'))return reply({error:'O modo de envio mudou. Atualize a conversa antes de responder.'},409);
    if(await readPhoneStatus(link)!=='CONNECTED')return reply({error:'O WhatsApp da clínica está desconectado. Confira Configurações → Integrações.'},409);
    if(input.action==='reply-template'){
      if(await windowOpen())return reply({error:'A janela foi reaberta. Atualize a conversa para responder.'},409);
      if(input.start!==true){
        const known=await messages().limit(1);
        if(known.error)throw new Error('database');
        if(!known.data?.length)return reply({error:'Conversa inválida.'},400);
      }
      if(typeof input.name!=='string'||! /^[a-z0-9_]{1,512}$/.test(input.name)||typeof input.language!=='string'||(live&&input.consent!==true))return reply({error:'Selecione um modelo e confirme a autorização de contato.'},400);
      const model=(await conversationTemplates(input.name)).find(row=>row.name===input.name&&row.language===input.language);
      if(!model)return reply({error:'Esse modelo já não está disponível ou aprovado na Meta.'},409);
      const values=input.values;
      if(!Array.isArray(values)||values.length!==model.variables.length||values.some(value=>typeof value!=='string'||!value.trim()||value.length>300||/[\r\n\t]/.test(value)))return reply({error:'Preencha os campos do modelo.'},400);
      const entries=new Map(model.variables.map((key,index)=>[key,values[index].trim() as string]));
      const body=model.body.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g,(_,key)=>entries.get(key)??'');
      if(body.length>4096)return reply({error:'A mensagem ficou longa demais.'},400);
      const keys=model.named?model.variables:[...model.variables].sort((a,b)=>Number(a)-Number(b));
      const parameters=keys.map(key=>({type:'text',text:entries.get(key),...(model.named?{parameter_name:key}:{})}));
      return reply({status:await sendClinicMessage(db,link,recipient,'reply-template:'+input.requestId,body,{
        type:'template',template:{name:model.name,language:{code:model.language},...(parameters.length?{components:[{type:'body',parameters}]}:{})},
      })});
    }
    if(typeof input.text!=='string'||!input.text.trim()||input.text.trim().length>4096)return reply({error:'Mensagem inválida.'},400);
    if(!await windowOpen())return reply({error:'A janela de 24 horas para texto livre está fechada. Escolha um modelo aprovado pela Meta.'},409);
    const text=input.text.trim();
    return reply({status:await sendClinicMessage(db,link,recipient,'reply:'+input.requestId,text,{type:'text',text:{body:text,preview_url:false}})});
  } catch {return reply({error:'Não foi possível concluir a operação. Confira o estado atual antes de tentar novamente.'},503);}
});
