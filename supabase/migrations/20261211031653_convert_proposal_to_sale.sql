begin;
create function public.convert_proposal_to_sale(
 business uuid, proposal_id text, customer text, payment_method text, installments integer, expected_value text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 proposal_state public.business_state;
 sale_state public.business_state;
 proposal jsonb;
 sales jsonb;
 sale jsonb;
 fields jsonb;
 sale_key text := 'proposal-'||proposal_id;
 ledger_key text := 'SALE-'||sale_key;
 sale_date text := ((now() at time zone 'America/Manaus')::date)::text;
begin
 if auth.uid() is null or not private.module_allowed(business,'proposals')
    or not private.module_allowed(business,'sales') then
  raise exception 'Permission denied';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into proposal_state from public.business_state
 where business_id=business and state_key='state:Propostas:records' for update;
 select value into proposal from jsonb_array_elements(coalesce(proposal_state.value::jsonb,'[]'))
 where value->>0=proposal_id;
 if proposal is null then raise exception 'Proposta não encontrada.'; end if;

 select * into sale_state from public.business_state
 where business_id=business and state_key='state:Vendas:records' for update;
 sales := coalesce(sale_state.value::jsonb,'[]');
 if exists (select 1 from jsonb_array_elements(sales) where value->>0=sale_key)
    or exists (select 1 from public.financial_transactions where business_id=business and id=ledger_key and source='sale')
    or proposal->>5='Convertida' then
  return jsonb_build_object('sale_id',sale_key,'already_converted',true);
 end if;
 if coalesce((proposal->>5) ~* '^(cancelad[oa]|recusad[oa]|rejeitad[oa]|inativ[oa])$',false) then
  raise exception 'Esta proposta não pode ser convertida no status atual.';
 end if;
 if not exists (select 1 from public.business_state
  where business_id=business and state_key='state:Configurações:integrations' and value::jsonb->>'sales'='true') then
  raise exception 'Ative Vendas integradas em Configurações para lançar a venda no Financeiro.';
 end if;
 if nullif(btrim(customer),'') is null or length(customer)>200
    or nullif(btrim(payment_method),'') is null or length(payment_method)>80
    or installments is null or installments not between 1 and 24 then
  raise exception 'Informe cliente, forma de pagamento e de 1 a 24 parcelas.';
 end if;
 if (proposal->>4) is distinct from expected_value then
  raise exception 'O valor da proposta mudou. Recarregue antes de converter.';
 end if;
 if coalesce(proposal->>4,'') !~ '[1-9]' then
  raise exception 'Informe um valor positivo na proposta antes de converter.';
 end if;
 fields := jsonb_build_object('Nome / título',proposal->>1,'Cliente',btrim(customer),
  'Forma de pagamento',btrim(payment_method),'Data',sale_date,'Valor',proposal->>4,'Status','Ativo',
  'Desconto (%)','0','Parcelas',installments::text,'Taxa (%)','0','Custo direto','0',
  'Proposta de origem',proposal_id,'_createdAt',now());
 sale := jsonb_build_array(sale_key,proposal->>1,btrim(payment_method),sale_date,proposal->>4,
  'Ativo','0',installments::text,btrim(customer),'0','0',coalesce(proposal->>11,''),'__fields:'||fields::text);
 perform public.write_business_state(business,'state:Vendas:records',(jsonb_build_array(sale)||sales)::text,coalesce(sale_state.version,0));
 if not exists(select 1 from public.financial_transactions where business_id=business and id=ledger_key and source='sale' and amount_cents>0) then
  raise exception 'Não foi possível gerar o lançamento financeiro da venda.';
 end if;
 perform public.write_business_state(business,'state:Propostas:records',(
  select jsonb_agg(case when value->>0=proposal_id then jsonb_set(value,'{5}','"Convertida"') else value end order by ord)
  from jsonb_array_elements(proposal_state.value::jsonb) with ordinality as rows(value,ord)
 )::text,proposal_state.version);
 return jsonb_build_object('sale_id',sale_key,'already_converted',false);
end $$;
revoke all on function public.convert_proposal_to_sale(uuid,text,text,text,integer,text) from public,anon;
grant execute on function public.convert_proposal_to_sale(uuid,text,text,text,integer,text) to authenticated;
commit;
