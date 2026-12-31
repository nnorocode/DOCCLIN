import {summarize,type FinanceTransaction} from "../../../app/inicio/finance-model.ts";
import {button,escape,page} from "../_shared/email.ts";
type Report={clinic:string;patients:number;appointments:number;done:number;start:string;end:string;until:string;ledger:FinanceTransaction[];
 days?:number[];previous?:{patients:number;done:number;start:string;end:string}};
const money=(value:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(value/100);
const date=(iso:string)=>iso.split("-").reverse().join("/");
const weekdays=["seg","ter","qua","qui","sex","sáb","dom"];
const table='<table role="presentation" width="100%" cellspacing="0" cellpadding="0"';
const heading=(title:string,detail:string)=>'<h2 style="margin:28px 0 4px;font-size:18px">'+title+'</h2><p style="margin:0 0 14px;font-size:13px;color:#556980">'+detail+'</p>';

function comparison(now:number,before:number|undefined,format:(value:number)=>string){
 if(before===undefined)return "";
 if(now===before)return "Igual à semana anterior";
 return format(Math.abs(now-before))+(now>before?" a mais":" a menos")+" que na semana anterior";
}
export function report(data:Report,week:string,cancel="https://docclin.nnorocode.com/inicio"){
 const totals=summarize(data.ledger,{start:data.start,end:data.end},"cash");
 const before=data.previous&&summarize(data.ledger,{start:data.previous.start,end:data.previous.end},"cash");
 const open=(kind:string,start:string,end:string)=>data.ledger.filter(row=>row.kind===kind).flatMap(row=>row.installments)
  .filter(p=>["pending","overdue"].includes(p.status)&&p.dueDate>=start&&p.dueDate<=end).reduce((sum,p)=>sum+p.amountCents,0);
 const bills=open("expense",week,data.until), late=open("income","",data.end), lateBills=open("expense","",data.end);
 if(![totals.receivedCents,totals.expensesCents,totals.profitCents,bills,late,lateBills].every(Number.isFinite))throw Error("Valores indisponíveis");
 const number=(value:number)=>String(value);
 const small=(label:string,value:string)=>'<td width="50%" style="padding-top:16px;font-size:13px;color:#b9c9de">'+label+'<br><b style="font-size:17px;color:#fff">'+value+'</b></td>';
 const tile=(label:string,value:number,previous?:number)=>'<td width="48%" valign="top" style="background:#f5f7fa;border-radius:16px;padding:16px 18px"><span style="font-size:13px;color:#405774">'+label+'</span><br><b style="font-size:26px;line-height:1.4">'+value+'</b><br><span style="font-size:12px;color:#556980">'+comparison(value,previous,number)+'</span></td>';
 const line=(label:string,value:number,alert=false)=>'<tr><td style="padding:12px 0;border-bottom:1px solid #e5ebf3;font-size:15px">'+label+'</td><td align="right" style="padding:12px 0;border-bottom:1px solid #e5ebf3;font-size:15px"><b'+(alert&&value?' style="color:#b45309"':'')+'>'+money(value)+'</b></td></tr>';
 const most=Math.max(1,...data.days??[]);
 const chart=data.days?.length===7&&data.appointments?table+' style="margin:0 0 8px"><tr>'+data.days.map((total,index)=>
  '<td align="center" valign="bottom" style="font-size:12px;color:#405774"><b style="color:#091c37">'+(total||"")+'</b><div style="width:26px;height:'+(total?Math.max(6,Math.round(total/most*64)):3)+'px;margin:4px auto 6px;border-radius:6px;background:'+(total?(total===most?"#ffab45":"#0a2346"):"#dee7f1")+'"></div>'+weekdays[index]+'</td>').join("")+'</tr></table>':"";
 const agenda=!data.appointments?"Nenhum compromisso na Agenda.":data.appointments===1?"1 compromisso agendado.":data.appointments+" compromissos agendados.";
 return page("Resumo semanal","Lucro em caixa de "+money(totals.profitCents)+". "+agenda,
 '<h1 style="margin:18px 0 6px;font-size:25px;line-height:1.2;letter-spacing:-.6px">Resumo da semana</h1>'+
 '<p style="margin:0 0 20px;font-size:14px;color:#556980"><b>'+escape(data.clinic)+'</b><br>Resultados de '+date(data.start)+' a '+date(data.end)+'</p>'+
 table+' style="background:#0a2346;border-radius:18px"><tr><td style="padding:22px 24px;color:#fff"><span style="font-size:13px;color:#b9c9de">Lucro em caixa</span><br><b style="font-size:32px;line-height:1.35">'+money(totals.profitCents)+'</b><br>'+
 '<span style="font-size:13px;color:#ffc98a">'+comparison(totals.profitCents,before?before.profitCents:undefined,money)+'</span>'+
 table+'><tr>'+small("Faturamento recebido",money(totals.receivedCents))+small("Despesas pagas",money(totals.expensesCents))+'</tr></table></td></tr></table>'+
 table+' style="margin-top:12px"><tr>'+tile("Consultas realizadas",data.done,data.previous?.done)+'<td width="4%" style="font-size:1px">&nbsp;</td>'+tile("Novos pacientes",data.patients,data.previous?.patients)+'</tr></table>'+
 heading("Esta semana","De "+date(week)+" a "+date(data.until)+". "+agenda)+chart+
 table+' style="margin-bottom:24px">'+line("Contas a vencer",bills)+(lateBills?line("Contas em atraso",lateBills,true):"")+line("A receber em atraso",late,true)+'</table>'+
 button("https://docclin.nnorocode.com/inicio","Abrir DOCCLIN"),
 "Este resumo chega toda segunda-feira porque você o ativou em Configurações. "+
 '<a href="'+escape(cancel)+'" style="color:#315c89">Cancelar este e-mail</a>');
}
