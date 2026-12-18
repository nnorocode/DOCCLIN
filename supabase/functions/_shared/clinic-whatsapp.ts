const env = (name: string) => Deno.env.get(name) ?? '';
const encode = new TextEncoder();
const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (data: string) => Uint8Array.from(atob(data), char => char.charCodeAt(0));

export async function tokenCipher(value: string, scope: string, decrypt = false) {
  const bytes = fromBase64(env('CLINIC_WHATSAPP_ENCRYPTION_KEY'));
  if (bytes.length !== 32) throw new Error('encryption configuration');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt','decrypt']);
  const additionalData = encode.encode(scope);
  if (decrypt) {
    const [iv, cipher] = value.split('.');
    return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:fromBase64(iv),additionalData},key,fromBase64(cipher)));
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,encode.encode(value));
  return toBase64(iv)+'.'+toBase64(new Uint8Array(cipher));
}

export async function meta(path: string, token: string | null, payload?: object, params?: URLSearchParams) {
  const version = env('META_GRAPH_VERSION') || 'v26.0';
  if (!/^v\d+\.0$/.test(version)) throw new Error('graph version');
  const response = await fetch('https://graph.facebook.com/'+version+'/'+path+(params ? '?'+params : ''), {
    method:payload ? 'POST':'GET', redirect:'error',
    headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {})},
    body:payload ? JSON.stringify(payload) : undefined, signal:AbortSignal.timeout(8000),
  });
  const json = await response.json();
  if (!response.ok || json.error) {
    const error = new Error('Meta API');
    // Explicit client rejection is safe to mark failed. Ambiguous delivery is never retried.
    error.name = response.status >= 400 && response.status < 500 ? 'MetaRejected' : 'MetaUnavailable';
    throw error;
  }
  return json;
}

export function normalizeClinicPhone(raw: unknown) {
  if (typeof raw !== 'string' || !/^\+?[0-9().\s-]+$/.test(raw.trim())) return '';
  const digits = raw.replace(/\D/g,'');
  if (raw.trim().startsWith('+')) return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  if (/^55[1-9]\d{9,10}$/.test(digits)) return digits;
  return /^[1-9]\d{9,10}$/.test(digits) ? '55'+digits : '';
}

const samples = {nome:'Paciente Exemplo',data:'30/12/2026',hora:'14:30'};
export async function catalogTemplate(title: unknown, text: unknown, category: unknown, business: string) {
  if (typeof title !== 'string' || typeof text !== 'string' || (category !== 'UTILITY' && category !== 'MARKETING')) return null;
  const label = title.trim();
  const clean = text.trim();
  if (label.length < 3 || label.length > 80 || !clean || clean.length > 1024 || /\{\{|\}\}|\t/.test(clean)) return null;
  const examples: string[] = [];
  const body = clean.replace(/\{(nome|data|hora)\}/g, (_, key: keyof typeof samples) => {
    examples.push(samples[key]);
    return '{{'+examples.length+'}}';
  });
  if (/[{}]/.test(body.replace(/\{\{\d+\}\}/g,'')) || body.startsWith('{{') || body.endsWith('}}')) return null;
  const slug = label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,48) || 'mensagem';
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(JSON.stringify([business,label,clean,category])))),n=>n.toString(16).padStart(2,'0')).join('').slice(0,24);
  return {name:'docclin_'+slug+'_'+hash,title:label,text:clean,body,examples,category};
}

export async function reminderTemplate(text: unknown) {
  if (typeof text !== 'string') return null;
  const clean=text.trim();
  if (!clean.includes('{data}') || clean.length>1024 || /\{\{|\}\}/.test(clean)) return null;
  const variables: Array<keyof typeof samples> = [];
  const body=clean.replace(/\{(nome|data|hora)\}/g,(_,key:keyof typeof samples)=>{
    variables.push(key);return '{{'+variables.length+'}}';
  });
  if (/[{}]/.test(body.replace(/\{\{\d+\}\}/g,'')) || !/^\p{L}/u.test(body) || /\}\}$/.test(body)) return null;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(clean))),n=>n.toString(16).padStart(2,'0')).join('').slice(0,16);
  return {name:'clinica_lembrete_consulta_'+hash,body,variables,examples:variables.map(key=>samples[key])};
}

export function eligibleReminders(timezone: string, now: Date, rule: any, agenda: any[], patients: any[], preview = false) {
  if (!rule?.enabled || !Number.isInteger(rule.days) || rule.days<0 || rule.days>365) return [];
  const pieces = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(part=>[part.type,part.value]));
  const localDate = pieces.year+'-'+pieces.month+'-'+pieces.day;
  const target = new Date(localDate+'T00:00:00Z');
  target.setUTCDate(target.getUTCDate()+rule.days);
  const targetDate=target.toISOString().slice(0,10);
  const currentMinute=Number(pieces.hour)*60+Number(pieces.minute);
  if (!preview&&(currentMinute < 8*60 || currentMinute >= 20*60)) return [];
  const directory=new Map(patients.filter(p=>p?.whatsappReminderOptIn===true).map(p=>[p.id,p]));
  return agenda.flatMap(event=>{
    if (event?.date!==targetDate || event.eventType!=='consulta' || (event.status??'pending')!=='pending' || event.attendanceOutcome || !event.patientId || !Number.isSafeInteger(event.id) || !Number.isInteger(event.startMinutes) || event.startMinutes<0 || event.startMinutes>=1440 || (rule.days===0 && event.startMinutes<=currentMinute)) return [];
    const patient=directory.get(event.patientId);
    const recipient=normalizeClinicPhone(patient?.phone);
    if (!recipient) return [];
    const hora=String(Math.floor(event.startMinutes/60)).padStart(2,'0')+':'+String(event.startMinutes%60).padStart(2,'0');
    const data=targetDate.split('-').reverse().join('/');
    const values={nome:String(patient.name||'Paciente').trim().slice(0,120)||'Paciente',data:rule.text.includes('{hora}') ? data : data+' às '+hora,hora};
    return [{recipient,values,requestKey:'reminder:'+event.id+':'+event.date+':'+event.startMinutes}];
  });
}

export const automationKinds = ['reservation','appointmentConfirmed','aftercare','return','birthday','billingDue'] as const;
type AutomationKind = typeof automationKinds[number];
type AutomationInput = {
  patients: {id:string;name:string;phone:string;birthday?:string}[];
  agenda: {id:string;rule:string;at:string;patientId:string;date:string;startMinutes:number}[];
  visits: {id:string;patientId:string;at:string;date:string;returnDate?:string}[];
  billing: {id:string;part:string;patientId:string;date:string}[];
};

export function clinicDate(timezone:string, date:Date) {
  if(!Number.isFinite(date.getTime()))return '';
  return new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}

export function shiftClinicDate(day:string, offset:number) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return '';
  const date=new Date(day+'T12:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)return '';
  date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
}

export function automationCandidates(timezone:string, now:Date, kind:AutomationKind, days:number, input:AutomationInput, preview=false) {
  const today=clinicDate(timezone,now);
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',hourCycle:'h23'}).format(now));
  if((!preview&&(hour<8||hour>=20))||!Number.isInteger(days)||days<0||days>365)return [];
  const before=shiftClinicDate(today,days), after=shiftClinicDate(today,-days);
  const patients=new Map(input.patients.map(patient=>[patient.id,patient]));
  const candidates:{id:string;patientId:string;date:string;time?:number}[]=[];
  if(kind==='reservation'||kind==='appointmentConfirmed'){
    for(const event of input.agenda)
      if(event.rule===kind&&event.date>=today&&clinicDate(timezone,new Date(event.at))===after)
        candidates.push({id:event.id,patientId:event.patientId,date:event.date,time:event.startMinutes});
  }
  if(kind==='aftercare'||kind==='return'){
    for(const visit of input.visits){
      if(kind==='aftercare'&&clinicDate(timezone,new Date(visit.at))===after)
        candidates.push({id:visit.id,patientId:visit.patientId,date:visit.date||after});
      if(kind==='return'&&visit.returnDate===before)
        candidates.push({id:visit.patientId+':'+before,patientId:visit.patientId,date:before});
    }
  }
  if(kind==='billingDue'){
    for(const part of input.billing)
      if(part.date===before)candidates.push({id:part.id+':'+part.part,patientId:part.patientId,date:before});
  }
  if(kind==='birthday'){
    for(const patient of patients.values()){
      if(!patient.birthday||!shiftClinicDate(patient.birthday,0))continue;
      const monthDay=patient.birthday.slice(5);
      const expected=before.slice(0,5)+monthDay;
      if(before===(shiftClinicDate(expected,0)||before.slice(0,5)+'02-28'))
        candidates.push({id:patient.id+':'+before.slice(0,4),patientId:patient.id,date:before});
    }
  }
  return candidates.flatMap(candidate=>{
    const patient=patients.get(candidate.patientId);
    const recipient=normalizeClinicPhone(patient?.phone);
    if(!patient||!recipient||!shiftClinicDate(candidate.date,0))return [];
    const time=candidate.time;
    const hora=typeof time==='number'&&Number.isInteger(time)&&time>=0&&time<1440
      ? String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0') : '';
    return [{
      recipient,requestKey:'automation:'+kind+':'+candidate.id,
      values:{nome:String(patient.name||'Paciente').trim().slice(0,120)||'Paciente',data:candidate.date.split('-').reverse().join('/'),hora},
    }];
  });
}

export function isPatientGreeting(body: unknown) {
  if(typeof body!=='string')return false;
  const text=body.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();
  return /^(?:(?:oi|ola|opa|e ai|bom dia|boa tarde|boa noite)(?: tudo (?:bem|bom))?|tudo bem)$/.test(text);
}

export type ClinicLink = {business_id:string;account_id:string;phone_id:string;display_phone:string;token_encrypted:string;dry_run:boolean;reminder_template:string|null};
export const deliveryEnabled = (link: ClinicLink) => !link.dry_run && env('CLINIC_WHATSAPP_LIVE_SEND') === 'true';
export const linkScope = (link: ClinicLink) => link.business_id+':'+link.account_id+':'+link.phone_id;

export async function sendClinicMessage(db: any, link: ClinicLink, recipient: string, key: string, text: string, content: object) {
  const live=deliveryEnabled(link);
  const token=live ? await tokenCipher(link.token_encrypted,linkScope(link),true) : null;
  const existing=await db.from('clinic_whatsapp_messages').insert({business_id:link.business_id,phone_id:link.phone_id,recipient,request_key:live?key:"simulation:"+key,body:text,direction:'outbound',status:live?'processing':'simulated'}).select('id').single();
  if(existing.error?.code==='23505') return 'duplicate';
  if(existing.error) throw new Error('database');
  if(!live) return 'simulated';
  const update=async(values:object)=>{
    const result=await db.from('clinic_whatsapp_messages').update(values).eq('id',existing.data.id).eq('business_id',link.business_id);
    if(result.error) throw new Error('database');
  };
  try {
    const response=await meta(link.phone_id+'/messages',token,{messaging_product:'whatsapp',to:recipient,...content});
    const providerId=response.messages?.[0]?.id;
    if(typeof providerId!=='string') throw new Error('delivery unknown');
    await update({status:'accepted',provider_id:providerId});
    return 'accepted';
  } catch(error) {
    if(error instanceof Error && error.name==='MetaRejected') {await update({status:'failed'});return 'failed';}
    return 'processing';
  }
}
