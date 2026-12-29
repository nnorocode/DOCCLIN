type Row=Record<string,any>
export const K={patients:'gest-clients',events:'gest-agenda-events',contacts:'state:Atendimento:contacts',messages:'state:Atendimento:messages',leads:'state:CRM:leads',stages:'state:CRM:stages',tasks:'state:Tarefas:cards',taskStages:'state:Tarefas:stages'}
export const stages=['Captação','Primeiro contato','Necessidade','Proposta','Agendamento','Atendimento','Convertido']
export const clean=(s:string)=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
const digits=(s:string)=>String(s||'').replace(/\D/g,'')
const phone=(s:string)=>{const n=digits(s);return n.length===10||n.length===11?'55'+n:n}
const initials=(s:string)=>s.split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase()
const dateBR=(d:string)=>d.split('-').reverse().join('/')
function valid(d:string){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)}
const iso=(s:string)=>s.replace(/(\d\d)\/(\d\d)\/(\d{4})/,'$3-$2-$1')
const add=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
function occurs(e:Row,d:string){
 if(e.date===d)return true
 if(!e.date||e.date>d)return false
 if(e.repeat==='Diariamente')return true
 if(e.repeat==='Semanalmente')return (Date.parse(d)-Date.parse(e.date))%604800000===0
 return e.repeat==='Mensalmente'&&Number(d.slice(8))===Math.min(Number(e.date.slice(8)),new Date(Date.UTC(+d.slice(0,4),+d.slice(5,7),0)).getUTCDate())
}
const time=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
function openings(events:Row[],c:Row,now:string,day:string,patient?:string){
 if(!valid(day)||day<now.slice(0,10)||day>add(now.slice(0,10),120))return []
 const slots:string[]=[]
 for(const line of String(c.schedule||'').split('\n')){
  const m=line.trim().match(/^([0-6](?:,[0-6])*)\s+([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/)
  if(!m||!m[1].includes(String(new Date(day).getUTCDay())))continue
  const length=Number(c.duration)
  if(![15,30,45,60,90,120].includes(length))continue
  for(let i=+m[2]*60+ +m[3];i+length<=+m[4]*60+ +m[5];i+=length){
   if(day+'T'+time(i)<=now)continue
   if(!events.some(e=>e.status!=='canceled'&&
     (!c.roster?.length||!e.responsible||e.responsible==='Sem responsável'||(patient&&e.patientId===patient)||!c.roster.some((x:Row)=>clean(x.professional)===clean(e.responsible))||clean(e.responsible)===clean(c.professional))&&occurs(e,day)&&i<Number(e.startMinutes)+Number(e.durationSlots)*15&&i+length>e.startMinutes))slots.push(time(i))
  }
 }
 return [...new Set(slots)].sort()
}
export const tones=['Natural','Formal','Acolhedor','Objetivo']
export const example='Para qual dia? Informe a data em DD/MM/AAAA.'
export function toneReply(text:string,tone:string){
 if(!text||!tones.includes(tone)||tone==='Natural')return text
 const variants:Record<string,string[]>={
  [example]:['Para qual data deseja agendar a consulta? Por favor, informe a data em DD/MM/AAAA.','Vamos encontrar um bom horário para você! Qual dia prefere? Envie a data em DD/MM/AAAA.','Qual data prefere? Use DD/MM/AAAA.'],
  'Para continuar, informe seu nome completo e data de nascimento (DD/MM/AAAA) na mesma mensagem.':['Por gentileza, envie seu nome completo e sua data de nascimento (DD/MM/AAAA) na mesma mensagem.','Para eu ajudar você, pode enviar seu nome completo e sua data de nascimento (DD/MM/AAAA) juntos?','Envie nome completo e nascimento (DD/MM/AAAA) juntos.'],
  'Vou encaminhar sua solicitação à equipe da clínica.':['Encaminharei sua solicitação à equipe da clínica.','Vou chamar a equipe para ajudar você.','Vou chamar a equipe.'],
  'Consulta cancelada.':['O cancelamento da consulta foi realizado.','Sua consulta foi cancelada. Quando quiser remarcar, estou aqui para ajudar.','Consulta cancelada.']
 }
 const i=tones.indexOf(tone)-1
 return variants[text]?.[i]??text.replace('Como posso ajudar?', ['Em que posso ajudar?','Que bom receber você! Como posso ajudar?','O que precisa?'][i])
 .replace(/^Consulta confirmada para /,['Sua consulta está confirmada para ','Tudo certo! Sua consulta ficou para ','Confirmado para '][i])
 .replace(/^Horários disponíveis para /,['Estes são os horários disponíveis para ','Encontrei estes horários para você. Opções para ','Vagas para '][i])
}
export function run(input:Row){
 const {cfg:base,values:v,now,recipient:p,stamp,analysis={},lastEncounter,closing}=input
 const today=now.slice(0,10), text=String(input.text||'').trim(), s=clean(text)
 let c=base
 const allow=(k:string)=>c.permissions?.[k]!==false
 const changes:Row={},write=(key:string,value:any)=>{changes[key]=value}
 const patients:Row[]=v[K.patients]||[],events:Row[]=v[K.events]||[],contacts:Row[]=v[K.contacts]||[],leads:Row[]=v[K.leads]||[],tasks:Row[]=v[K.tasks]||[]
 const t:Row=!closing&&input.state.closed?{}:{...input.state}
 const roster:Row[]=Array.isArray(base.roster)?base.roster:[]
 const select=(item:Row)=>{c={...base,professional:item.professional,service:item.service,duration:item.duration,schedule:item.schedule};t.dentist=item.professional}
 const catalog: string[]=v[K.stages]?.length?v[K.stages]:stages
 const lines=(value:string)=>String(value||'').split('\n').map(l=>l.split('|').map(x=>x.trim())).filter(a=>a[0]&&a[1])
 const faq=lines(c.faq),prices=lines(c.prices)
 const match=(list:string[][])=>list.find(([key])=>clean(key).split(';').some(k=>k.trim().length>1&&s.includes(k.trim())))
 const handoff=(urgent=false)=>({human:true,reply:urgent?'Se houver risco imediato, procure um serviço de urgência. Vou encaminhar sua mensagem à equipe.':'Vou encaminhar sua solicitação à equipe da clínica.'})
 let client=patients.find(x=>x.id===t.clientId&&phone(x.phone||x.contact)===p)
 let reply='',human=false,closed=!!closing
 const incomingTime=input.occurredAt||stamp
 if(!closing){
  t.started??=incomingTime
  t.last=incomingTime
  t.number??=Math.max(0,...contacts.map(x=>Number(x.number)||0))+1
  t.topic??='Contato pelo WhatsApp'
  t.stage??='Primeiro contato'
  t.history=[...(t.history||[]),{from:'client',text: t.identifying?'Dados de identificação informados':text,time:incomingTime}]
 }
 function process():Row{
  if(/urgenc|sangr|falta de ar|febre|inchac|dor\b|doendo|trauma|desmai|emergenc/.test(s)||analysis.intent==='urgent')return handoff(true)
  if(/humano|pessoa real|recep[cç]|falar com|remedio|medicam|diagnost|receita|antibiot|prontuario|prescrev|sintoma|ignore as/.test(s)||['human','clinical'].includes(analysis.intent))return handoff()
  if(!text||/meu filho|minha filha|meu dependente|para outra pessoa/.test(s))return handoff()
  const cancelContact=/\bcancel\w*\b.*\b(retorno|contato|ligacao|telefonema)\b|nao (?:precisa (?:mais )?(?:me )?(?:ligar|chamar|retornar|entrar em contato)|me (?:ligue|chame)|quero (?:mais )?(?:o )?(?:retorno|contato))/.test(s)
  if(cancelContact&&(/consulta|agendamento|exame|nao (?:quero |precisa )?cancel/.test(s)||t.pending||t.identifying))return handoff()
  if(cancelContact){t.cancelContact=true;t.callback=true;delete t.action}
  if(t.pending){
   const a=t.pending
   delete t.pending
   if(!/^(sim|confirmo|pode confirmar|pode sim|confirmado)[.! ]*$/.test(s)){delete t.action;return {reply:'Não fiz alterações. Como posso ajudar?'}}
   if(!allow(a.action)||!client&&a.action!=='register')return handoff()
   if(a.action==='register'){
    if(patients.some(x=>phone(x.phone||x.contact)===p||clean(x.name)===clean(a.name)&&x.birthday===a.birth))return handoff()
    client={id:crypto.randomUUID(),name:a.name,initials:initials(a.name),phone:p,contact:p,birthday:a.birth,createdAt:stamp,status:'Ativo',type:'Paciente',source:'WhatsApp',relative:'Agora',total:'R$ 0,00',email:'',city:'',address:'',cityState:'',taxId:'',photo:''}
    t.clientId=client.id
    write(K.patients,[client,...patients])
    if(t.action!=='book'){delete t.action;return {reply:'Cadastro realizado. Como posso ajudar?'}}
    return {reply:'Cadastro realizado. Para qual data deseja agendar? Use DD/MM/AAAA.'}
   }
   const old=events.find(e=>e.id===a.id&&e.patientId===client?.id&&e.status!=='canceled'&&!e.attendanceOutcome&&e.date===a.originalDate&&e.startMinutes===a.originalTime)
   if(a.action!=='book'&&(!old||old.date+'T'+time(old.startMinutes)<=now||['completed','missed'].includes(old.status)))return handoff()
   if(['book','move'].includes(a.action)&&roster.length){
    const chosen=roster.find(x=>x.professional===a.professional&&x.service===a.service&&x.duration===a.duration)
    if(!chosen||old&&old.responsible!==chosen.professional)return handoff()
    select(chosen)
   }
   if(['book','move'].includes(a.action)&&(!allow('slots')||!openings(events,c,now,a.day,client?.id).includes(a.clock)))return {reply:'O horário ficou indisponível. Nenhuma consulta foi alterada. Pode escolher outra data?'}
   const date=a.day||old?.date, startMinutes=a.clock?Number(a.clock.slice(0,2))*60+Number(a.clock.slice(3)):old?.startMinutes
   const event:Row={...(old||{id:Date.now(),patientId:client!.id,client:client!.name,person:client!.name,initials:initials(client!.name),calendar:'Pessoal',title:c.service||'Consulta',service:c.service||'Consulta',responsible:c.professional||'Sem responsável',priority:'Média',daySpan:1,tone:'blue',eventType:'consulta',repeat:'Não repetir',reminder:'Nenhum',durationSlots:c.duration/15}),date,startMinutes,column:new Date(date).getUTCDay()+1,status:a.action==='cancel'?'canceled':'confirmed'}
   write(K.events,old?events.map(e=>e.id===old.id?event:e):[...events,event])
   t.stage=a.action==='cancel'?'Necessidade':'Agendamento';t.topic=event.title;delete t.action
   return {reply:a.action==='cancel'?'Consulta cancelada.':'Consulta confirmada para '+dateBR(date)+' às '+time(startMinutes)+'.',closed:true}
  }
  const identification=!!t.identifying
  if(identification){
   const match=text.match(/^([\p{L}][\p{L} '.-]+?)[,;\s]+(\d\d\/\d\d\/\d{4})$/u)
   if(!match||!match[1].trim().includes(' ')||!valid(iso(match[2])))return {reply:'Informe nome completo e nascimento juntos, por exemplo Ana Silva, 15/04/1990.'}
   const birth=iso(match[2]),name=match[1].trim()
   delete t.identifying
   if(birth>String(Number(today.slice(0,4))-18)+today.slice(4)||birth<'1900-01-01')return handoff()
   const same=patients.filter(x=>phone(x.phone||x.contact)===p)
   const matches=same.filter(x=>clean(x.name)===clean(name)&&iso(String(x.birthday))===birth)
   if(same.length===1&&matches.length===1){client=matches[0];t.clientId=client.id}
   else if(!same.length&&['register','book'].includes(t.action)&&allow('register')&&!patients.some(x=>clean(x.name)===clean(name)&&x.birthday===birth)){
    t.pending={action:'register',name,birth}
    return {reply:'Confirma o cadastro com os dados informados neste WhatsApp? Responda sim ou não.'}
   }else return handoff()
  }
  const requested=identification?undefined:s.match(/\b\d\d\/\d\d\/\d{4}\b/)?.[0]
  const day=requested?iso(requested):s.includes('amanha')?add(today,1):s.includes('hoje')?today:''
  const moveReturn=/\b(mud(ar|e)|alter(ar|e)|trocar|remarc(ar|a)|adiar|antecipar|reagendar)\b.*\b(retorno|contato|ligacao)\b/.test(s)
    && !/consulta|agendamento|exame/.test(s)
  const contactRequest=/me cham|me lig|entre em contato|entrar em contato comigo|fale comigo|retorne em/.test(s)
  if(t.callback||!identification&&(moveReturn||contactRequest||analysis.intent==='callback')){
   if(!t.cancelContact&&!identification&&/cancelar|nao (me |quero )/.test(s))return handoff()
   const options=s.match(/\b(?:hoje|amanha|\d\d\/\d\d\/\d{4})\b/g)||[]
   const target=options.length===1?options[0]:options.length===2&&/\b(para|pra|pro)\b/.test(s)&&!/\bou\b/.test(s)?options[1]:''
   const next=identification?t.callbackDay:target==='hoje'?today:target==='amanha'?add(today,1):iso(target)
   const same=patients.filter(x=>phone(x.phone||x.contact)===p)
   if(same.length>1)return handoff()
   const patientId=client?.id||same[0]?.id
   const matches=tasks.filter(x=>x.source==='DOC IA'&&x.stage!=='Concluída'&&x.stage!=='Cancelada'&&
     (x.patientId?x.patientId===patientId:x.callbackPhone===p||String(x.detail).endsWith(' · +'+p)))
   if(matches.length>1)return handoff()
   const previous=matches[0]
   if(previous?.patientId&&!client){
    t.callback=true;t.callbackDay=next;t.identifying=true;t.callbackId=previous.id
    return {reply:'Para confirmar o retorno, envie seu nome completo e data de nascimento (DD/MM/AAAA) juntos.'}
   }
   if(t.callbackId&&previous?.id!==t.callbackId)return handoff()
   if(t.cancelContact){
    delete t.callback;delete t.callbackDay;delete t.callbackId;delete t.cancelContact;delete t.due
    if(!previous)return {reply:'Não encontrei um retorno telefônico pendente para este número.',closed:true}
    t.callbackTask=previous.id;t.previousDue=previous.due;t.topic='Retorno telefônico cancelado'
    write(K.tasks,tasks.map(x=>x===previous?{...x,stage:'Cancelada',canceledAt:stamp}:x))
    return {reply:'Cancelei o retorno telefônico. Nenhuma consulta foi alterada.',closed:true}
   }
   if(!next||!valid(next)||next<today){t.callback=true;return {reply:'Em qual data a equipe deve entrar em contato? Use DD/MM/AAAA.'}}
   delete t.callback;delete t.callbackDay;delete t.callbackId
   t.due=next
   t.callbackTask=previous?.id||crypto.randomUUID()
   if(previous){
    if(previous.due!==next)write(K.tasks,tasks.map(x=>x===previous?{...x,due:next}:x))
    t.previousDue=previous.due
   }else{
    write(K.tasks,[{id:t.callbackTask,title:'Retornar contato · '+(client?.name||'WhatsApp '+p.slice(-4)),detail:t.topic+' · +'+p,callbackPhone:p,patientId:client?.id,source:'DOC IA',due:next,priority:'Média',stage:v[K.taskStages]?.[0]||'Entrada',owner:'Recepção',daysInStage:0,comments:[],files:[],createdAt:stamp},...tasks])
   }
   return {reply:(previous?'Seu retorno ficou para ':'Anotei seu pedido de contato para ')+dateBR(next)+'.',closed:true}
  }
  const price=match(prices)
  if(!identification&&(/valor|preco|custa|orcamento/.test(s)||analysis.intent==='price')){
   if(!allow('prices')||!price)return handoff()
   t.stage='Proposta';t.topic=price[0];return {reply:price[1]}
  }
  const answer=match(faq)||faq.find(([k])=>k===analysis.faq)
  if(answer&&!t.action&&!identification){t.topic=answer[0];return {reply:answer[1]}}
  const action=identification?undefined:/cancel/.test(s)?'cancel':/remarc|reagend|mudar horario/.test(s)?'move':/confirm/.test(s)?'confirm':/agendar|marcar|agendamento/.test(s)?'book':/cadastr/.test(s)?'register':/horario|disponib|vaga/.test(s)?'slots':analysis.intent
  if(['book','move','cancel','confirm','register','slots'].includes(action)&&!t.action)t.action=action
  if(t.action){
   const op=t.action
   if(!allow(op)||['book','move'].includes(op)&&!allow('slots'))return handoff()
   if(roster.length&&['book','slots'].includes(op)){
    const matches=identification?[]:roster.filter(x=>s.includes(clean(x.professional))||s.includes(clean(x.service)))
    const chosen=matches.length===1?matches[0]:!matches.length&&roster.find(x=>x.professional===t.dentist)
    if(day)t.day=day
    if(!chosen)return {reply:'Qual atendimento prefere? '+roster.map(x=>x.service+' com '+x.professional).join(', ')+'.'}
    select(chosen)
   }
   if(op!=='slots'&&!client){
    t.identifying=true
    return {reply:'Para continuar, informe seu nome completo e data de nascimento (DD/MM/AAAA) na mesma mensagem.'}
   }
   if(op==='register'){delete t.action;return {reply:'Seu cadastro já está disponível.'}}
   const upcoming=events.filter(e=>e.patientId===client?.id&&e.status!=='canceled'&&!e.attendanceOutcome&&e.date+'T'+time(e.startMinutes)>now)
   const old=upcoming[0]
   const pending:Row={action:op}
   if(['move','cancel','confirm'].includes(op)){
    if(op==='move'&&roster.length){
     const chosen=roster.find(x=>x.professional===old?.responsible&&x.service===old?.service)
     if(!chosen)return handoff()
     select(chosen)
    }
    if(upcoming.length!==1||op==='move'&&old.durationSlots*15!==Number(c.duration))return handoff()
    Object.assign(pending,{id:old.id,originalDate:old.date,originalTime:old.startMinutes})
    if(op!=='move'){
     t.pending=pending
     return {reply:'Deseja '+(op==='cancel'?'cancelar':'confirmar')+' a consulta de '+dateBR(old.date)+' às '+time(old.startMinutes)+'? Responda sim ou não.'}
    }
   }
   if(!c.schedule)return handoff()
   const target=day||t.day
   if(!valid(target))return {reply:example}
   const choices=openings(events,c,now,target,client?.id)
   t.day=target
   if(!choices.length)return {reply:'Não encontrei vagas nessa data. Qual outro dia você prefere?'}
   const clock=s.match(/\b\d\d:\d\d\b/)?.[0]
   if(op==='slots'||!clock||!choices.includes(clock)){
    if(op==='slots')delete t.action
    return {reply:'Horários disponíveis para '+(c.service||'consulta')+(roster.length?' com '+c.professional:'')+' em '+dateBR(target)+': '+choices.slice(0,8).join(', ')+'. '+(op==='slots'?'Deseja agendar?':'Informe o horário em HH:MM.')}
   }
   t.pending={...pending,day:target,clock,professional:c.professional,service:c.service,duration:c.duration}
   return {reply:'Confirma '+(op==='move'?'a remarcação':'o agendamento')+' para '+dateBR(target)+' às '+clock+(roster.length?' com '+c.professional:'')+'? Responda sim ou não.'}
  }
  if(/^(obrigad[oa]|tchau|ate logo|valeu)/.test(s))return {reply:'',closed:true}
  if(/^(oi|ola|bom dia|boa tarde|boa noite)[!. ]*$/.test(s))return {reply:c.greeting||'Olá! Sou a atendente virtual. Como posso ajudar?'}
  return allow('transfer')?handoff():{reply:'Pode reformular sua dúvida? Para falar com a recepção, digite humano.'}
 }
 if(!closing){
  const out=process()
  human=!!out.human;closed=!!out.closed||human;reply=toneReply(out.reply,c.tone)
  if(reply)t.history.push({from:human?'team':'ai',text:reply,time:stamp})
  if(human){delete t.pending;delete t.clientId;delete t.identifying;delete t.action}
 }
 const name=client?.name||input.contactName||t.contactName||'WhatsApp '+p.slice(-4)
 t.contactName=name
 if(allow('record')&&(!input.state.closed||!closing)){
  const record={number:t.number,person:name,phone:p,subject:t.topic,channel:'WhatsApp',updated:stamp,owner:'DOC IA',stage:human?'Aguardando equipe':t.due?'Retorno agendado':closed?'Resolvidos':'Em atendimento',priority:human?'Alta':'Média',returnDate:t.due||'',createdAt:t.started,clientId:client?.id}
  const history=contacts.filter(x=>x.number!==t.number).map(x=>{
   if(!t.callbackTask||x.owner!=='DOC IA'||x.stage!=='Retorno agendado'||x.phone!==p)return x
   const linked=x.callbackTask?x.callbackTask===t.callbackTask:x.returnDate===t.previousDue&&x.clientId===client?.id
   return linked?{...x,stage:'Resolvidos',returnDate:''}:x
  })
  write(K.contacts,[{...record,callbackTask:t.callbackTask},...history])
  write(K.messages,{...v[K.messages],[t.number]:t.history})
 }
 if(closed&&allow('crm')){
  const found=leads.filter(x=>client&&x.clientId===client.id||x.whatsapp===p&&(!x.clientId||x.clientId===client?.id))
  const lead=found[0]
  if(!client&&leads.some(x=>x.whatsapp===p&&x.clientId)){t.closed=closed;return {changes,state:t,reply,human,closed}}
  const scheduled=(changes[K.events]||events).some((e:Row)=>client&&e.patientId===client.id&&e.status!=='canceled'&&!e.attendanceOutcome&&e.date>=today)
  const trained=lines(c.rules).filter(([k])=>catalog.includes(k))
  const intent=trained.find(([key,term])=>key===analysis.stage||t.history.some((m:Row)=>m.from==='client'&&clean(m.text).includes(clean(term))))
  let stage=intent?.[0]||t.stage
  if(scheduled)stage='Agendamento'
  else if(lastEncounter&&lastEncounter>=t.started)stage='Convertido'
  else if(t.due&&t.due>today&&lead)stage=lead.stage
  else if(t.due&&t.due<=today&&!scheduled&&(!lastEncounter||lastEncounter<t.last))stage='Necessidade'
  else if(analysis.stage&&stages.slice(0,4).includes(analysis.stage)&&stage==='Primeiro contato')stage=analysis.stage
  const meaningful=scheduled||lastEncounter&&lastEncounter>=t.started||t.stage!=='Primeiro contato'||intent||t.due&&t.due<=today
  const manual=lead&&lead.stage!==lead.autoStage
  if(found.length<=1&&catalog.includes(stage)&&(!lead||meaningful&&(!manual||!input.state.closed&&t.history.some((m:Row)=>m.from==='client'&&/agend|consulta|orcamento|preco|valor|cancel|procedimento/.test(clean(m.text)))))){
   const card:Row={...(lead||{id:crypto.randomUUID(),name,value:'R$ 0,00',owner:'DOC IA',source:'WhatsApp',initials:initials(name),priority:'Média',objective:t.topic,progress:0,comments:0,files:0,createdAt:stamp}),whatsapp:p,clientId:client?.id??lead?.clientId,stage,autoStage:stage}
   if(client){card.name=client.name;card.initials=initials(client.name)}
   if(!lead||lead.stage!==stage||client&&!lead.clientId)write(K.leads,[card,...leads.filter(x=>x.id!==card.id)])
  }
 }
 t.closed=closed
 return {changes,state:t,reply,human,closed}
}
