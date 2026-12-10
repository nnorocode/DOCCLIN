begin;
-- Keep the proven inventory/agenda workflow inside the same transaction. The
-- implementation is moved out of the exposed schema and cannot be called directly.
alter function public.finalize_encounter(uuid,text,jsonb,jsonb,integer) set schema private;
alter function private.finalize_encounter(uuid,text,jsonb,jsonb,integer) rename to finalize_encounter_v1;
revoke all on function private.finalize_encounter_v1(uuid,text,jsonb,jsonb,integer) from public,anon,authenticated;

create function private.receipt_parts(id text, amount bigint, parts integer, first_due date) returns jsonb
language plpgsql immutable set search_path='' as $$
declare result jsonb:='[]'; n integer; due date;
begin
 if amount<0 or parts not between 1 and 12 or first_due is null then raise exception 'Recebimento inválido.'; end if;
 for n in 1..parts loop
  due:=least((date_trunc('month',first_due)::date+make_interval(months=>n-1)+make_interval(days=>extract(day from first_due)::integer-1))::date,(date_trunc('month',first_due)::date+make_interval(months=>n)-interval '1 day')::date);
  result:=result||jsonb_build_array(jsonb_build_object('id',id||'-'||n,'transactionId',id,'number',n,'total',parts,'amountCents',amount/parts+case when n=parts then amount%parts else 0 end,'dueDate',due::text,'status','pending'));
 end loop;
 return result;
end $$;
revoke all on function private.receipt_parts(text,bigint,integer,date) from public,anon,authenticated;

create function public.finalize_encounter(business uuid, patient text, document jsonb, encounter jsonb, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; stored jsonb; payment jsonb; terms jsonb; choices jsonb; commissions jsonb:='[]';
 line jsonb; choice jsonb; allocation bigint; allocated bigint:=0; gross bigint; amount bigint; rate numeric; fee numeric;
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
  n:=n+1;
  allocation:=case when n=count_lines then greatest(0,amount-allocated) when gross>0 then floor(amount::numeric*round((line->>'price')::numeric*(line->>'quantity')::numeric*100)/gross)::bigint else 0 end;
  allocated:=allocated+allocation;
  choice:=coalesce(choices->(line->>'id'),'{}'); mode:=coalesce(choice->>'mode','catalog');
  if mode not in ('catalog','custom','none') then raise exception 'Escolha de comissão inválida.'; end if;
  rate:=case when mode='none' then 0 when mode='custom' then (choice->>'rate')::numeric else coalesce((terms->(line->>'serviceId')->>'commissionRate')::numeric,0) end;
  if rate is null or rate not between 0 and 100 or rate='NaN'::numeric then raise exception 'Percentual de comissão inválido.'; end if;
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
revoke all on function public.finalize_encounter(uuid,text,jsonb,jsonb,integer) from public,anon;
grant execute on function public.finalize_encounter(uuid,text,jsonb,jsonb,integer) to authenticated;

create function public.register_manual_commission(business uuid, commission_id uuid, source_id text, professional text, rate numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare source public.financial_transactions; existing public.financial_transactions; amount bigint; base bigint; tx jsonb; ledger_id text:='COMMISSION-'||commission_id; today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if commission_id is null or rate is null or rate not between 0 and 100 or rate='NaN'::numeric or length(trim(professional)) not between 1 and 160 or professional is null then raise exception 'Comissão inválida.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into existing from public.financial_transactions t where t.business_id=business and t.id=ledger_id;
 if existing.id is not null then
  if existing.data->>'commissionOriginId' is distinct from source_id or existing.data->>'customer' is distinct from trim(professional) or (existing.data->>'commissionRate')::numeric is distinct from rate then raise exception 'Identificador de comissão já utilizado.'; end if;
  return jsonb_build_object('data',existing.data,'version',existing.version);
 end if;
 select * into source from public.financial_transactions t where t.business_id=business and t.id=source_id;
 if source.id is null or source.data->>'kind'<>'income' or coalesce((source.data->>'cancelled')::boolean,false) then raise exception 'Receita de origem inválida.'; end if;
 base:=(source.data->>'grossCents')::bigint-round((source.data->>'grossCents')::numeric*(source.data->>'discountBps')::numeric/10000);
 amount:=round(base*rate/100);
 tx:=jsonb_build_object('id',ledger_id,'description','Comissão · '||trim(professional),'kind','expense','category','Comissões','source','manual','customer',trim(professional),'commissionOriginId',source_id,'commissionRate',rate,'commissionBaseCents',base,'competenceDate',today::text,'grossCents',amount,'discountBps',0,'taxBps',0,'feeBps',0,'directCostCents',0,'paymentMethod','A definir','installments',private.receipt_parts(ledger_id,amount,1,today));
 insert into public.financial_transactions(business_id,id,source,amount_cents,data) values(business,ledger_id,'manual',amount,tx);
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'commission_created:'||ledger_id);
 return jsonb_build_object('data',tx,'version',1);
end $$;
revoke all on function public.register_manual_commission(uuid,uuid,text,text,numeric) from public,anon;
grant execute on function public.register_manual_commission(uuid,uuid,text,text,numeric) to authenticated;

-- Automatic commissions and manually linked commissions cannot be rewritten via
-- the generic manual transaction editor. Settlements remain the single write path.
alter function public.save_finance_batch(uuid,jsonb,jsonb) set schema private;
alter function private.save_finance_batch(uuid,jsonb,jsonb) rename to save_finance_batch_v1;
revoke all on function private.save_finance_batch_v1(uuid,jsonb,jsonb) from public,anon,authenticated;
create function public.save_finance_batch(business uuid,documents jsonb,versions jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if exists(select 1 from jsonb_array_elements(documents) d where d ? 'commissionOriginId' or d ? 'clinicalCommissionId' or exists(select 1 from public.financial_transactions t where t.business_id=business and t.id=d->>'id' and t.data ? 'commissionOriginId')) then raise exception 'Edite a comissão pela área de comissões.'; end if;
 perform private.save_finance_batch_v1(business,documents,versions);
end $$;
revoke all on function public.save_finance_batch(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_finance_batch(uuid,jsonb,jsonb) to authenticated;
create or replace function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare transaction public.financial_transactions; installments jsonb; part jsonb; updated jsonb; number integer; today date; clinical public.clinical_records; payment_data jsonb;
begin
 if expected_version is null or expected_version<0 then raise exception 'Informe uma versão válida.'; end if;
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if action is null or action not in ('settle','cancel','reopen') then raise exception 'Invalid action'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into transaction from public.financial_transactions t where t.business_id=business and t.id=transaction_id for update;
 if transaction.id is null or transaction.version<>expected_version then raise exception 'Registro financeiro alterado por outra pessoa.'; end if;
 if coalesce((transaction.data->>'cancelled')::boolean,false) then raise exception 'Lançamento cancelado.'; end if;
 select value into part from jsonb_array_elements(transaction.data->'installments') where value->>'id'=installment_id;
 if part is null then raise exception 'Parcela não encontrada.'; end if;
 if action='settle' and part->>'status'='paid' then return jsonb_build_object('data',transaction.data,'version',transaction.version); end if;
 if action='settle' and part->>'status'='cancelled' then raise exception 'Parcela cancelada.'; end if;
 today:=(now() at time zone 'America/Manaus')::date; number:=(part->>'number')::integer;
 updated:=case when action='settle' then part||jsonb_build_object('status','paid','settledAt',today::text)
 when action='reopen' or part->>'status'='paid' then (part-'settledAt')||jsonb_build_object('status','pending') else (part-'settledAt')||jsonb_build_object('status','cancelled') end;
 select jsonb_agg(case when value->>'id'=installment_id then updated else value end) into installments from jsonb_array_elements(transaction.data->'installments');
 update public.financial_transactions t set data=t.data||jsonb_build_object('installments',installments),version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=business and t.id=transaction_id returning * into transaction;
 if transaction.encounter_id is not null and transaction.data ? 'clinicalCommissionId' then
  select r.* into clinical from public.clinical_records r join public.encounters e on e.business_id=r.business_id and e.patient_id=r.patient_id where e.business_id=business and e.id=transaction.encounter_id for update of r;
  select jsonb_agg(case when value->>'id'=transaction.encounter_id::text then jsonb_set(value,'{payment,commissions}',(select jsonb_agg(case when c->>'id'=transaction.data->>'clinicalCommissionId' then (c-'paidAt')||jsonb_build_object('cancelled',updated->>'status'='cancelled')||case when updated->>'status'='paid' then jsonb_build_object('paidAt',today::text) else '{}'::jsonb end else c end) from jsonb_array_elements(value->'payment'->'commissions') c)) else value end) into payment_data from jsonb_array_elements(clinical.data->'encounters');
  update public.clinical_records set data=clinical.data||jsonb_build_object('encounters',payment_data) where id=clinical.id;
  update public.encounters e set data=(select value from jsonb_array_elements(payment_data) where value->>'id'=transaction.encounter_id::text) where e.business_id=business and e.id=transaction.encounter_id;
 elsif transaction.encounter_id is not null then
  select r.* into clinical from public.clinical_records r join public.encounters e on e.business_id=r.business_id and e.patient_id=r.patient_id where e.business_id=business and e.id=transaction.encounter_id for update of r;
  select jsonb_agg(case when value->>'id'=transaction.encounter_id::text then
   value||jsonb_build_object('paidDates',case when action='settle' then coalesce(value->'paidDates','{}')||jsonb_build_object(number::text,today::text) else coalesce(value->'paidDates','{}')-number::text end,
   'cancelledInstallments',coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(value->'cancelledInstallments','[]')) v where v::text<>number::text),'[]')||case when updated->>'status'='cancelled' then jsonb_build_array(number) else '[]'::jsonb end)
   else value end) into payment_data from jsonb_array_elements(clinical.data->'encounters');
  update public.clinical_records set data=clinical.data||jsonb_build_object('encounters',payment_data) where id=clinical.id;
  update public.encounters e set data=(select value from jsonb_array_elements(payment_data) where value->>'id'=transaction.encounter_id::text) where e.business_id=business and e.id=transaction.encounter_id;
 end if;
 insert into public.payment_events(business_id,transaction_id,installment,action) values(business,transaction_id,number,action);
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'finance_'||action||':'||transaction_id||':'||installment_id);
 return jsonb_build_object('data',transaction.data,'version',transaction.version);
end $$;

commit;
