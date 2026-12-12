create function public.save_catalog_pricing(business uuid, entries jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare entry record;
begin
  if jsonb_typeof(entries) is distinct from 'object'
     or (select count(*) from jsonb_object_keys(entries)) <> (case when entries ? 'gest-catalog-records' then 5 else 4 end)
     or not (entries ?& array['gest-priced-catalog','state:Catálogo:commercial-terms','state:Precificação:draft'])
     or (select count(*) from jsonb_object_keys(entries) as key where key like 'state:Catálogo:inputs:%') <> 1 then
    raise exception 'Dados da precificação inválidos.';
  end if;

  for entry in select key, value from jsonb_each(entries) order by key loop
    if jsonb_typeof(entry.value->'version') is distinct from 'number' or entry.value->'value' is null or entry.value->'value'='null'::jsonb then
      raise exception 'Dados da precificação inválidos.';
    end if;
    perform public.write_business_state(business,entry.key,(entry.value->'value')::text,(entry.value->>'version')::integer);
  end loop;
end;
$$;
revoke all on function public.save_catalog_pricing(uuid,jsonb) from public,anon;
grant execute on function public.save_catalog_pricing(uuid,jsonb) to authenticated;

create or replace function public.finalize_encounter(business uuid, patient text, document jsonb, encounter jsonb, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; stored jsonb; payment jsonb; terms jsonb; choices jsonb; commissions jsonb:='[]';
 line jsonb; choice jsonb; catalog_price text; reviewed_price numeric; allocation bigint; allocated bigint:=0; gross bigint; amount bigint; rate numeric; fee numeric;
 n integer:=0; count_lines integer; count_parts integer; due date; benefit text; mode text; entry jsonb; tx jsonb; ledger_id text; clinical public.clinical_records;
begin
 -- The nested workflow authorizes the user, serializes the business, validates
 -- version/idempotency and recalculates prices and stock costs before we use them.
 result:=private.finalize_encounter_v1(business,patient,document,encounter,expected_version);
 if (result->>'already_finalized')::boolean or encounter->'payment' is null then return result; end if;
 select e.data into stored from public.encounters e where e.business_id=business and e.id=(encounter->>'id')::uuid;
 payment:=encounter->'payment'; choices:=payment->'choices';
 if jsonb_typeof(payment)<>'object' or jsonb_typeof(choices) is distinct from 'object' then raise exception 'Informe as escolhas de comissão do atendimento.'; end if;
 if coalesce(payment->>'receiptMode','') not in ('single','installments') then raise exception 'Modo de recebimento inválido.'; end if;
 due:=(payment->>'firstReceiptDate')::date;
 if due is null or payment->>'firstReceiptDate'<>to_char(due,'YYYY-MM-DD') then raise exception 'Data do recebimento inválida.'; end if;
 fee:=(payment->>'feePercent')::numeric;
 if fee is null or fee not between 0 and 100 or fee='NaN'::numeric then raise exception 'Taxa inválida.'; end if;
 amount:=round((stored->>'amount')::numeric*100);
 select value::jsonb into terms from public.business_state s where s.business_id=business and state_key='state:Catálogo:commercial-terms';
 count_lines:=jsonb_array_length(stored->'order'->'lines');
 if (select count(distinct l->>'id') from jsonb_array_elements(stored->'order'->'lines') l)<>count_lines then raise exception 'Serviços duplicados ou sem identificação.'; end if;
 select coalesce(sum(round((l->>'price')::numeric*(l->>'quantity')::numeric*100)),0) into gross from jsonb_array_elements(stored->'order'->'lines') l;
 for line in select * from jsonb_array_elements(stored->'order'->'lines') loop
  select (reviewed->>'catalogPrice')::numeric into reviewed_price
  from jsonb_array_elements(encounter->'order'->'lines') reviewed where reviewed->>'id'=line->>'id';
  if reviewed_price is not null and (line->>'serviceId') is not null then
    select item->>4 into catalog_price
    from public.business_state s
    cross join lateral jsonb_array_elements(s.value::jsonb) item
    where s.business_id=business and s.state_key in ('gest-catalog-records','gest-priced-catalog') and item->>0=line->>'serviceId'
    order by s.state_key limit 1;
    catalog_price:=regexp_replace(coalesce(catalog_price,''),'[^0-9,.-]','','g');
    if strpos(catalog_price,',')>0 then catalog_price:=replace(replace(catalog_price,'.',''),',','.'); end if;
    if nullif(catalog_price,'')::numeric is distinct from reviewed_price then
      raise exception 'O preço do catálogo mudou. Remova e adicione o serviço novamente antes de finalizar.';
    end if;
  end if;
  n:=n+1;
  allocation:=case when n=count_lines then greatest(0,amount-allocated) when gross>0 then floor(amount::numeric*round((line->>'price')::numeric*(line->>'quantity')::numeric*100)/gross)::bigint else 0 end;
  allocated:=allocated+allocation;
  choice:=coalesce(choices->(line->>'id'),'{}'); mode:=coalesce(choice->>'mode','catalog');
  if mode not in ('catalog','custom','none') then raise exception 'Escolha de comissão inválida.'; end if;
  rate:=case when mode='none' then 0 when mode='custom' then (choice->>'rate')::numeric else coalesce((terms->(line->>'serviceId')->>'commissionRate')::numeric,0) end;
  if rate is null or rate not between 0 and 100 or rate='NaN'::numeric then raise exception 'Percentual de comissão inválido.'; end if;
  if mode='catalog' and jsonb_typeof(payment->'reviewedCatalogRates')='object'
     and coalesce((payment->'reviewedCatalogRates'->>(line->>'id'))::numeric,0) is distinct from rate then
   raise exception 'A comissão do catálogo mudou. Reabra a revisão do atendimento antes de finalizar.';
  end if;
  if round(allocation*rate/100)>0 then
   benefit:=trim(choice->>'beneficiary');
   if benefit is null or length(benefit) not between 1 and 160 then raise exception 'Informe o beneficiário da comissão.'; end if;
   due:=coalesce(nullif(choice->>'dueDate',''),payment->>'firstReceiptDate')::date;
   if due is null then raise exception 'Informe o vencimento da comissão.'; end if;
   if length(line->>'id') not between 1 and 100 then raise exception 'Identificação de serviço inválida.'; end if;
   commissions:=commissions||jsonb_build_array(jsonb_build_object('id',line->>'id','service',line->>'name','serviceId',line->>'serviceId','mode',mode,'rate',rate,'baseCents',allocation,'amountCents',round(allocation*rate/100),'beneficiary',benefit,'dueDate',due::text));
  end if;
 end loop;
 payment:=jsonb_build_object('receiptMode',payment->>'receiptMode','firstReceiptDate',payment->>'firstReceiptDate','processor',left(coalesce(payment->>'processor',''),160),'feePercent',fee,'choices',choices,'commissions',commissions);
 stored:=stored||jsonb_build_object('payment',payment);
 update public.encounters e set data=stored where e.business_id=business and e.id=(stored->>'id')::uuid;
 if amount>0 then
  ledger_id:='CLIN-'||(stored->>'id'); count_parts:=case when payment->>'receiptMode'='single' then 1 else (stored->>'installments')::integer end;
  update public.financial_transactions t set data=t.data||jsonb_build_object('clinicalEncounterId',stored->>'id','clinicalPatientId',patient,'processor',payment->>'processor','customerInstallments',stored->'installments','feeBps',round(fee*100),'installments',private.receipt_parts(ledger_id,amount,count_parts,(payment->>'firstReceiptDate')::date)) where t.business_id=business and t.id=ledger_id;
 end if;
 for entry in select * from jsonb_array_elements(commissions) loop
  ledger_id:='CLINCOM-'||(stored->>'id')||'-'||(entry->>'id');
  tx:=jsonb_build_object('id',ledger_id,'description','Comissão · '||(entry->>'beneficiary')||' · '||(entry->>'service'),'kind','expense','category','Comissões','source','clinical','customer',entry->>'beneficiary','clinicalEncounterId',stored->>'id','clinicalPatientId',patient,'clinicalCommissionId',entry->>'id','commissionRate',entry->'rate','commissionBaseCents',entry->'baseCents','competenceDate',stored->>'date','grossCents',entry->'amountCents','discountBps',0,'taxBps',0,'feeBps',0,'directCostCents',0,'paymentMethod','A definir','installments',private.receipt_parts(ledger_id,(entry->>'amountCents')::bigint,1,(entry->>'dueDate')::date));
  insert into public.financial_transactions(business_id,id,source,encounter_id,amount_cents,data) values(business,ledger_id,'clinical',(stored->>'id')::uuid,(entry->>'amountCents')::bigint,tx);
  insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'commission_created:'||ledger_id);
 end loop;
 update public.clinical_records r set data=jsonb_set(r.data,'{encounters}',(select jsonb_agg(case when e->>'id'=stored->>'id' then stored else e end) from jsonb_array_elements(r.data->'encounters') e)) where r.business_id=business and r.patient_id=patient returning * into clinical;
 return jsonb_build_object('data',clinical.data,'version',clinical.version,'already_finalized',false);
end $$;
