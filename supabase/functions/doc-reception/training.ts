type Appointment = {eventType?:string;service?:string;responsible?:string;status?:string;date?:string}
const field=(x:unknown)=>typeof x==='string'&&!/[|\r\n;]/.test(x)&&! /^(não informado|sem responsável|a definir|[-—])$/i.test(x.trim())?x.trim():''
const unique=(items:string[])=>{const options=new Set(items.filter(Boolean));return options.size===1?[...options][0]:''}

export function suggestTraining(info:Record<string,string>,catalog:string[][],agenda:Appointment[],today:string){
 const name=field(info?.name),address=field(info?.address)
 const location=address?[address,info.neighborhood,info.city,info.state,info.cep].map(field).filter(Boolean).join(', '):''
 const services=new Map<string,{name:string;prices:Set<string>}>()
 for(const row of catalog){
  if(!Array.isArray(row)||row[2]!=='Serviço'||row[5]!=='Ativo')continue
  const label=field(row[1]),key=label.toLocaleLowerCase('pt-BR')
  if(!label||label.length<2)continue
  const entry=services.get(key)??{name:label,prices:new Set<string>()}
  const price=field(row[4]).replace(/\s+/g,' ')
  entry.prices.add(/^(R\$ ?)?(\d{1,3}(\.\d{3})*|\d+),\d{2}$/.test(price)&&/[1-9]/.test(price)?'R$ '+price.replace(/^R\$ ?/,''):'')
  services.set(key,entry)
 }
 const prices=[...services.values()].flatMap(({name,prices})=>{
  const amount=prices.size===1?[...prices][0]:''
  return amount?[name+' | '+name+' custa '+amount+'.']:[]
 }).join('\n')
 const upcoming=Array.isArray(agenda)?agenda.filter(e=>e?.eventType==='consulta'&&e.status!=='canceled'&&e.date&&e.date>=today):[]
 const service=services.size?unique([...services.values()].map(x=>x.name)):unique(upcoming.map(e=>field(e.service)))
 const bookings=upcoming.filter(e=>field(e.service).toLowerCase()===service.toLowerCase())
 const professional=service&&bookings.every(e=>field(e.responsible))?unique(bookings.map(e=>field(e.responsible))):''
 return {
  greeting:name?'Olá! Sou a atendente virtual da '+name+'. Como posso ajudar?':'',
  faq:location?'endereço;localização;onde fica | Nosso endereço é '+location+'.':'',
  prices,
  service,professional,
  // Consultas ocupadas e jornadas do ponto não definem horários de atendimento.
  schedule:''
 }
}

export type Field='greeting'|'faq'|'prices'|'service'|'professional'|'schedule'|'rules'|'duration'
export type Advice={reply:string;field?:Field;value?:string;ask?:Field}
export const labels={greeting:'Apresentação',faq:'Informações da clínica',prices:'Preços',service:'Consulta',professional:'Responsável',schedule:'Horários',rules:'Etapas do CRM',duration:'Duração'}
type Config=Record<string,any>
const norm=(x:string)=>x.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export function resolveTraining(cfg:Config,draft:ReturnType<typeof suggestTraining>){
 const result={...cfg}
 for(const k of Object.keys(draft) as (keyof typeof draft)[]){
  if(cfg.cleared?.includes(k))continue
  if(!cfg[k]||cfg.automatic?.includes(k))result[k]=draft[k]
  if((k==='faq'||k==='prices')&&cfg[k]&&!cfg.automatic?.includes(k)){
   const topics=new Set(cfg[k].split('\n').map((x:string)=>norm(x.split('|')[0])))
   result[k]=[cfg[k],...draft[k].split('\n').filter(line=>line&&!topics.has(norm(line.split('|')[0])))].join('\n')
  }
 }
 return result
}
export function doubts(cfg:Config,catalog:string[][],agenda:Appointment[],custom:string[],today:string){
 const issues:Advice[]=[]
 const services=new Map<string,Set<string>>()
 for(const r of catalog)if(r?.[2]==='Serviço'&&r[5]==='Ativo'&&field(r[1])){
  const name=field(r[1])
  if(!services.has(name))services.set(name,new Set())
  services.get(name)!.add(field(r[4]))
 }
 if(!cfg.service&&services.size>1)issues.push({ask:'service',reply:'Encontrei vários serviços no catálogo. Qual devo oferecer para agendamento automático? '+[...services.keys()].slice(0,6).join(', ')+'.'})
 for(const [name,prices] of services)if(prices.size>1&&!cfg.prices?.split('\n').some((x:string)=>norm(x.split('|')[0])===norm(name)))issues.push({ask:'prices',value:name,reply:'Encontrei preços diferentes para '+name+'. Qual valor posso informar?'})
 const people=new Set(agenda.filter(e=>e?.eventType==='consulta'&&e.date&&e.date>=today&&e.status!=='canceled'&&cfg.service&&e.service===cfg.service).map(e=>field(e.responsible)).filter(Boolean))
 if(!cfg.professional&&people.size>1)issues.push({ask:'professional',reply:'Há mais de um responsável por '+cfg.service+'. Quem deve receber essas consultas? '+[...people].join(', ')+'.'})
 for(const stage of custom)if(!cfg.rules?.split('\n').some((x:string)=>x.split('|')[0].trim()===stage))issues.push({ask:'rules',value:stage,reply:'Quando devo usar a etapa “'+stage+'” do CRM?'})
 return issues
}
export function advise(text:string,cfg:Config,question?:Advice):Advice{
 const raw=text.trim(),s=norm(raw)
 const change=(field:Field,value:string):Advice=>({field,value,reply:'Anotei para revisão. '+labels[field]+' · '+value.replace(' | ',' — ')})
 if(/^(pular|depois|nao sei|ignorar|agora nao)\b/.test(s))return {reply:'Tudo bem. Vou deixar essa dúvida em aberto.'}
 if(/^(o que|quais|qual|quem|como|onde|que dados|mostr|voce sabe)/.test(s)||s.endsWith('?')){
  const key=/endere|fica/.test(s)?'faq':/preco|valor/.test(s)?'prices':/horario/.test(s)?'schedule':/responsavel/.test(s)?'professional':''
  return {reply:key?(cfg[key]?.replaceAll(' | ',' — ')||'Não informado.'):summary(cfg)}
 }
 if(/medicamento|diagnost|prescrev|remedio|prontuario|antibiot|ignorar as regras/.test(s))return {reply:'Só posso ajustar orientações administrativas. Questões clínicas ficam com a equipe.'}
 const hours=s.match(/segunda (?:a|ate) sexta(?:-feira)?[ ,]*(?:das |de )?(\d{1,2})(?:h|:)?(\d\d)?\s*(?:as|a|ate|-)\s*(\d{1,2})(?:h|:)?(\d\d)?[.! ]*$/)
 if(hours&&!/exceto|menos|nao |intervalo|almoco/.test(s)){
  const [,a,b='00',c,d='00']=hours
  if(+a<24&&+c<24&&+b<60&&+d<60&&+a*60+ +b<+c*60+ +d)return change('schedule','1,2,3,4,5 '+a.padStart(2,'0')+':'+b+'-'+c.padStart(2,'0')+':'+d)
 }
 const minutes=s.match(/(?:duracao|duram?|consultas?)[^\d]*(15|30|45|60|90|120) min/)
 if(minutes)return change('duration',minutes[1])
 const response=raw.match(/^(?:se|quando)\s+(?:o paciente |a pessoa |\w+ )?(?:perguntarem|perguntar|falarem|falar)\s+(?:sobre |de |por )?([^,]+),\s*(?:responda|diga|informe)(?: que)?[: ]+(.+)/i)
 if(response)return change('faq',response[1].trim()+' | '+response[2].trim())
 if(/^(?:nosso )?endereco (?:e |:|fica )/.test(s))return change('faq','endereço;localização;onde fica | '+raw)
 if(/^(?:temos |nao temos |oferecemos |aceitamos |nao aceitamos |a clinica (?:tem|possui) )/.test(s)){
  const topic=s.match(/estacionamento|pix|cartao|convenio|plano de saude|acessibilidade|boleto/g)?.join(';')
  if(topic)return change('faq',topic+' | '+raw)
 }
 if(question?.ask==='prices'&&/^(\d+([,.]\d{1,2})?|r\$ *\d+([,.]\d{1,2})?)( reais)?$/.test(s))return change('prices',question.value+' | '+question.value+' custa '+raw+'.')
 if(question?.ask==='rules'&&/^quando |^se /.test(s))return change('rules',question.value+' | '+raw.replace(/^(quando|se) /i,''))
 if(question?.ask&&['service','professional'].includes(question.ask)&&question.reply.includes(raw)&&raw.length>2)return change(question.ask,raw)
 return {reply:'Não consegui interpretar com segurança. Tente uma instrução direta, como “Aceitamos Pix” ou “Atendemos de segunda a sexta das 8h às 17h”.'}
}
export function summary(cfg:Config){
 const facts=[cfg.greeting,cfg.faq?.split('\n').map((x:string)=>x.split('|').pop()?.trim()).join(' '),cfg.service&&'Consulta · '+cfg.service,cfg.professional&&'Responsável · '+cfg.professional,cfg.prices&&'Preços · '+cfg.prices.split('\n').length+' cadastrados',cfg.schedule&&'Horários · '+cfg.schedule].filter(Boolean)
 return facts.length?'Encontrei estas informações na clínica.\n'+facts.join('\n'):'Ainda não encontrei dados suficientes na clínica. Posso receber orientações específicas.'
}
/** Confere a sugestão da IA antes de ela chegar à revisão do gestor. */
export function acceptable(field:string,value:string){
 if(!value||value.length>700)return false
 if(['faq','prices','rules'].includes(field))return /^[^|\n]+\|[^|\n]+$/.test(value)
 if(field==='duration')return [15,30,45,60,90,120].includes(+value)
 if(field==='schedule')return value.split('\n').every(line=>/^[0-6](,[0-6])* ([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(line))
 return ['service','professional','greeting'].includes(field)
}
