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
  prices:prices.length<=3000?prices:'',
  service,professional,
  // Consultas ocupadas e jornadas do ponto não definem horários de atendimento.
  schedule:''
 }
}
