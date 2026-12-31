// Mesma moldura dos modelos em supabase/templates, para os e-mails enviados pelo Resend.
export const escape=(text:string)=>text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export const button=(href:string,label:string)=>'<a href="'+escape(href)+'" style="background:#0a2346;color:#ffffff;display:inline-block;padding:14px 24px;border-radius:26px;font-size:15px;font-weight:bold;text-decoration:none">'+label+'</a>';
export const page=(title:string,preview:string,body:string,footer:string)=>'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+'</title></head>'+
'<body style="margin:0;background:#f5f7fa;font-family:Arial,Helvetica,sans-serif;color:#091c37"><div style="display:none;max-height:0;overflow:hidden">'+escape(preview)+'</div>'+
'<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:26px 12px">'+
'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#fff;border:1px solid #dee7f1;border-radius:22px">'+
'<tr><td style="padding:24px 30px 18px"><img src="https://docclin.nnorocode.com/brand/doclin-transparent.png" width="146" alt="DOCCLIN" style="display:block;width:146px;height:auto"></td></tr>'+
'<tr><td style="padding:0 30px 28px"><div style="width:36px;height:4px;border-radius:3px;background:#ffab45"></div>'+body+
'<p style="border-top:1px solid #e5ebf3;padding-top:20px;margin:26px 0 0;font-size:13px;line-height:1.6;color:#556980">'+footer+'</p></td></tr></table>'+
'<p style="color:#62778d;font-size:12px">DOCCLIN &nbsp;·&nbsp; Desenvolvido por Noro Code</p></td></tr></table></body></html>';
