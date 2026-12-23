import {summarize,type FinanceTransaction} from "../../../app/inicio/finance-model.ts";
type Report={clinic:string;patients:number;appointments:number;done:number;start:string;end:string;until:string;ledger:FinanceTransaction[]};
const money=(value:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(value/100);
const date=(iso:string)=>iso.split("-").reverse().join("/");
export function report(data:Report,week:string){
 const totals=summarize(data.ledger,{start:data.start,end:data.end},"cash");
 const bills=data.ledger.filter(row=>row.kind==="expense").flatMap(row=>row.installments)
  .filter(p=>["pending","overdue"].includes(p.status)&&p.dueDate>=week&&p.dueDate<=data.until)
  .reduce((sum,p)=>sum+p.amountCents,0);
 if(![totals.receivedCents,totals.expensesCents,totals.profitCents,bills].every(Number.isFinite))throw Error("Valores indisponíveis");
 const clinic=data.clinic.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
 const lines=(items: [string,string|number][])=>items.map(([label,value])=>'<tr><td style="padding:10px 0;border-bottom:1px solid #e6edf5">'+label+'</td><td align="right"><b>'+value+'</b></td></tr>').join("");
 return '<div style="font:15px Arial;color:#11294a;max-width:540px;margin:auto;background:#f6f9fc;border-radius:20px;overflow:hidden">'+
 '<div style="background:#081b38;color:white;padding:24px;font-size:21px"><b>DOCCLIN</b> · Resumo semanal</div><div style="padding:24px"><h2>'+clinic+'</h2>'+
 '<h3>Resultados de '+date(data.start)+' a '+date(data.end)+'</h3><table width="100%">'+
 lines([["Faturamento recebido",money(totals.receivedCents)],["Despesas pagas",money(totals.expensesCents)],["Lucro em caixa",money(totals.profitCents)],["Novos pacientes",data.patients],["Consultas realizadas",data.done]])+
 '</table><h3>De '+date(week)+' a '+date(data.until)+'</h3><table width="100%">'+lines([["Compromissos agendados",data.appointments],["Contas a vencer",money(bills)]])+
 '</table><p><a href="https://docclin.nnorocode.com/inicio">Abrir DOCCLIN</a></p><small>Para desativar o resumo, acesse Configurações → Conta.</small></div></div>';
}
