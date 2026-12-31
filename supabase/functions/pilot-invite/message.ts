import {button,escape,page} from "../_shared/email.ts";
export function message(pilot:{person:string;clinic:string;expires_at:string},link:string){
 const until=new Date(pilot.expires_at).toLocaleDateString("pt-BR",{timeZone:"America/Manaus"});
 const item=(text:string)=>'<tr><td valign="top" style="padding:5px 10px 5px 0;color:#ffab45;font-weight:bold">✓</td><td style="padding:5px 0;font-size:15px;line-height:1.5;color:#405774">'+text+'</td></tr>';
 return page("Convite para o DOCCLIN Pro","2 meses de acesso completo, sem cartão.",
 '<h1 style="margin:18px 0 14px;font-size:25px;line-height:1.2;letter-spacing:-.6px">'+escape(pilot.person.trim().split(/\s+/)[0])+', seu acesso ao DOCCLIN Pro está liberado</h1>'+
 '<p style="font-size:16px;line-height:1.6;color:#405774;margin:0 0 14px">Convidamos a <b>'+escape(pilot.clinic)+'</b> para usar o plano Pro por 2 meses, sem custo.</p>'+
 '<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px">'+item("Agenda, prontuário, financeiro e equipe no mesmo lugar")+item("Sem cartão e sem cobrança automática")+item("Os 2 meses começam quando você confirma o cadastro")+'</table>'+
 button(link,"Criar minha conta"),
 "Use este mesmo e-mail no cadastro. O convite vale até "+until+" e é individual. Se você não pediu acesso ao DOCCLIN, ignore esta mensagem.");
}
