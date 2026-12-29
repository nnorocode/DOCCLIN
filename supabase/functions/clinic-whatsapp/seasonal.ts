import {clinicDate,normalizeClinicPhone,shiftClinicDate} from '../_shared/clinic-whatsapp.ts';
import {seasonalTitles} from './media.ts';

function nthWeekday(year: number, month: number, weekday: number, occurrence: number) {
  const first = new Date(Date.UTC(year,month,1,12));
  return new Date(Date.UTC(year,month,1 + ((7 + weekday - first.getUTCDay()) % 7) + 7 * (occurrence - 1),12));
}
function easterSunday(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), month = Math.floor((h + l - 7 * m + 114) / 31) - 1, day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year,month,day,12));
}

export function holiday(id:string,year:number){
  const fixed:Record<string,string>={'new-year':'01-01','womens-day':'03-08','consumer-day':'03-15',
    'lovers-day':'06-12','client-day':'09-15',christmas:'12-25'};
  if(!seasonalTitles.has(id))return '';
  if(fixed[id])return year+'-'+fixed[id];
  const movable:Record<string,Date>={'mothers-day':nthWeekday(year,4,0,2),'fathers-day':nthWeekday(year,7,0,2),
    'black-friday':nthWeekday(year,10,5,4),easter:easterSunday(year),carnival:easterSunday(year)};
  return shiftClinicDate(movable[id].toISOString().slice(0,10),id==='carnival'?-47:0);
}

export type Campaign={id:string;automaticSend?:boolean;offset:string;audience:string;customAudience:string;patientIds?:string[];message:string;image?:string};
type Patient={id?:string;name:string;phone:string;birthday?:string;status:string;whatsappCampaignOptIn:boolean};
export function seasonalCandidates(rule:Campaign,people:Patient[],now:Date,timezone:string,preview=false){
  const days=new Map([['No dia',0],['1 dia antes',1],['3 dias antes',3],['7 dias antes',7]]).get(rule.offset);
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',hourCycle:'h23'}).format(now));
  if(days===undefined||!seasonalTitles.has(rule.id)||(!preview&&(rule.automaticSend!==true||hour<8||hour>=20)))return [];
  const today=clinicDate(timezone,now);
  let date=shiftClinicDate(today,days);
  if(preview){
    const year=Number(today.slice(0,4));
    date=holiday(rule.id,year);
    if(date<today)date=holiday(rule.id,year+1);
  }
  if(date!==holiday(rule.id,Number(date.slice(0,4))))return [];
  const ids=rule.patientIds===undefined ? null : new Set(Array.isArray(rule.patientIds)?rule.patientIds:[]);
  const names=new Set(String(rule.customAudience||'').toLowerCase().split(',').map(n=>n.trim()).filter(Boolean));
  const birthdays=Array.from({length:7},(_,i)=>shiftClinicDate(date,i).slice(5));
  const seen=new Set<string>();
  const targets:Patient[]=preview?[{name:'Contato fictício',phone:'+12025550123',status:'Ativo',whatsappCampaignOptIn:true,birthday:''}]:people;
  return targets.flatMap(person=>{
    if(person?.status!=='Ativo'||person.whatsappCampaignOptIn!==true)return [];
    const recipient=normalizeClinicPhone(person.phone);
    const nome=String(person.name||'').trim();
    if(!recipient||seen.has(recipient)||!nome)return [];
    if(!preview){
      if(rule.audience==='Lista personalizada'){
        if(ids ? !person.id || !ids.has(person.id) : !names.has(nome.toLowerCase())||people.filter(p=>String(p.name).trim().toLowerCase()===nome.toLowerCase()).length!==1)return [];
      }else if(rule.audience==='Clientes com aniversário próximo'){
        if(!person.birthday||!shiftClinicDate(person.birthday,0)||!birthdays.includes(person.birthday.slice(5)))return [];
      }else if(rule.audience!=='Todos os clientes ativos')return [];
    }
    seen.add(recipient);
    return [{recipient,requestKey:'seasonal:'+rule.id+':'+date+':'+recipient,
      values:{nome:nome.slice(0,120),data:date.split('-').reverse().join('/'),hora:''}}];
  });
}
