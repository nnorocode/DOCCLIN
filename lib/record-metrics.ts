export function recordMetric(label:string, view:string, rows:string[][]):string {
 const number=(value:string)=>{const text=String(value??'').replace(/[^\d,.-]/g,'');return Number(text.includes(',')?text.replace(/\./g,'').replace(',','.'):text)||0;};
 const status=(row:string[])=>row[view==='Estoque'?6:5]??'';
 const match=label.toLocaleLowerCase('pt-BR');
 if(/margem|conversão|lucro|entradas no mês|atraso|tempo médio/.test(match))return '—';
 if(/valor|total vendido|custo|pendentes/.test(match) && !/arquiv|document/.test(match)){
  const filtered=/pendente/.test(match)?rows.filter(row=>/Pendente|Proposta|A receber/.test(status(row))):rows;
  const total=filtered.reduce((sum,row)=>sum+(view==='Estoque'?number(row[5])*number(row[3]):number(row[4])),0);
  return total.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 }
 if(/crítico/.test(match))return String(rows.filter(row=>/Crítico|Sem estoque/.test(status(row)) || number(row[3])===0).length);
 if(/cancelad/.test(match))return String(rows.filter(row=>/Cancelad/.test(status(row))).length);
 if(/abert|pendente/.test(match))return String(rows.filter(row=>/Pendente|Proposta|Em andamento/.test(status(row))).length);
 if(/ativos|ativas/.test(match))return String(rows.filter(row=>/Ativo|Ativa|Normal/.test(status(row))).length);
 if(/serviços/.test(match))return String(rows.filter(row=>row[2]==='Serviço').length);
 if(/produtos/.test(match)&&view==='Catálogo')return String(rows.filter(row=>row[2]==='Produto').length);
 return String(rows.length);
}
