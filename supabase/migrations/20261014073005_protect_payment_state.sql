begin;
create or replace function public.save_finance_batch(business uuid, documents jsonb, versions jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare entry jsonb; existing public.financial_transactions; amount bigint; id text; installment jsonb; sum_parts bigint;
begin
 if jsonb_typeof(documents) is distinct from 'array' or jsonb_typeof(versions) is distinct from 'object' then raise exception 'Dados financeiros inválidos.'; end if;
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 for entry in select * from jsonb_array_elements(documents) loop
  id:=entry->>'id'; amount:=(entry->>'grossCents')::bigint;
  if id is null or length(id) not between 1 and 160 or amount is null or amount<0 or coalesce(entry->>'kind','') not in ('income','expense') or entry->>'source' is distinct from 'manual' then raise exception 'Lançamento financeiro inválido.'; end if;
  select * into existing from public.financial_transactions t where t.business_id=business and t.id=entry->>'id' for update;
  if existing.source is not null and existing.source<>'manual' then raise exception 'Lançamento automático deve ser alterado na origem.'; end if;
  if coalesce(existing.version,0)<>coalesce((versions->>id)::integer,0) then raise exception 'Registro financeiro alterado por outra pessoa.'; end if;
  if coalesce((entry->>'cancelled')::boolean,false) is distinct from coalesce((existing.data->>'cancelled')::boolean,false) then raise exception 'Use a operação de cancelamento das parcelas.'; end if;
  if versions->>id is null or (versions->>id)::integer<0 then raise exception 'Informe uma versão válida.'; end if;
  if jsonb_typeof(entry->'installments') is distinct from 'array' or entry->>'competenceDate' is null then raise exception 'Parcelas ou competência inválidas.'; end if;
  if existing.id is not null and exists(select 1 from jsonb_array_elements(existing.data->'installments') p where p->>'status'='paid') and (entry->'installments' is distinct from existing.data->'installments' or entry->>'grossCents' is distinct from existing.data->>'grossCents' or entry->>'discountBps' is distinct from existing.data->>'discountBps' or entry->>'kind' is distinct from existing.data->>'kind') then raise exception 'Estorne os recebimentos antes de alterar os valores ou parcelas.'; end if;
  if jsonb_array_length(entry->'installments') not between 1 and 24 then raise exception 'Parcelas inválidas.'; end if;
  if coalesce((entry->>'discountBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'taxBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'feeBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'directCostCents')::bigint,-1)<0 then raise exception 'Valores ou percentuais inválidos.'; end if;
  perform (entry->>'competenceDate')::date;
  sum_parts:=0;
  for installment in select * from jsonb_array_elements(entry->'installments') loop
   if installment->>'amountCents' is null or installment->>'dueDate' is null or installment->>'id' is null or (installment->>'number')::integer is null or (installment->>'number')::integer<1 or (installment->>'amountCents')::bigint<0 or coalesce(installment->>'status','') not in ('pending','paid','cancelled') then raise exception 'Parcela inválida.'; end if;
   if installment->>'settledAt' is distinct from (select p->>'settledAt' from jsonb_array_elements(coalesce(existing.data->'installments','[]')) p where p->>'id'=installment->>'id') then raise exception 'Use a liquidação para alterar o recebimento.'; end if;
   if installment->>'transactionId' is distinct from id then raise exception 'Parcela de outro lançamento.'; end if;
   if coalesce((select p->>'status' from jsonb_array_elements(coalesce(existing.data->'installments','[]')) p where p->>'id'=installment->>'id'),'pending') is distinct from installment->>'status' then raise exception 'Use a liquidação para alterar a situação da parcela.'; end if;
   perform (installment->>'dueDate')::date; sum_parts:=sum_parts+(installment->>'amountCents')::bigint;
  end loop;
  if (select count(distinct p->>'id') from jsonb_array_elements(entry->'installments') p)<>jsonb_array_length(entry->'installments') or (select count(distinct p->>'number') from jsonb_array_elements(entry->'installments') p)<>jsonb_array_length(entry->'installments') then raise exception 'Parcelas duplicadas.'; end if;
  if sum_parts<>amount-round(amount*(entry->>'discountBps')::numeric/10000) then raise exception 'Soma das parcelas diverge do valor líquido.'; end if;
  if existing.id is null then insert into public.financial_transactions(business_id,id,source,amount_cents,data) values(business,id,'manual',amount,entry);
  else update public.financial_transactions t set amount_cents=amount,data=entry,version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=business and t.id=entry->>'id'; end if;
  insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'finance_saved:'||id);
 end loop;
end $$;
create or replace function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare transaction public.financial_transactions; installments jsonb; part jsonb; updated jsonb; number integer; today date; clinical public.clinical_records; payment_data jsonb;
begin
 if expected_version is null or expected_version<0 then raise exception 'Informe uma versão válida.'; end if;
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if action is null or action not in ('settle','cancel') then raise exception 'Invalid action'; end if;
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
 when part->>'status'='paid' then (part-'settledAt')||jsonb_build_object('status','pending') else (part-'settledAt')||jsonb_build_object('status','cancelled') end;
 select jsonb_agg(case when value->>'id'=installment_id then updated else value end) into installments from jsonb_array_elements(transaction.data->'installments');
 update public.financial_transactions t set data=t.data||jsonb_build_object('installments',installments),version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=business and t.id=transaction_id returning * into transaction;
 if transaction.encounter_id is not null then
  select r.* into clinical from public.clinical_records r join public.encounters e on e.business_id=r.business_id and e.patient_id=r.patient_id where e.business_id=business and e.id=transaction.encounter_id for update of r;
  select jsonb_agg(case when value->>'id'=transaction.encounter_id::text then
   value||jsonb_build_object('paidDates',case when action='settle' then coalesce(value->'paidDates','{}')||jsonb_build_object(number::text,today::text) else coalesce(value->'paidDates','{}')-number::text end,
   'cancelledInstallments',coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(value->'cancelledInstallments','[]')) v where v::text<>number::text),'[]')||case when updated->>'status'='cancelled' then jsonb_build_array(number) else '[]'::jsonb end)
   else value end) into payment_data from jsonb_array_elements(clinical.data->'encounters');
  update public.clinical_records set data=clinical.data||jsonb_build_object('encounters',payment_data) where id=clinical.id;
  update public.encounters e set data=(select value from jsonb_array_elements(payment_data) where value->>'id'=transaction.encounter_id::text) where e.business_id=business and e.id=transaction.encounter_id;
 end if;
 insert into public.payment_events(business_id,transaction_id,installment,action) values(business,transaction_id,number,action);
 return jsonb_build_object('data',transaction.data,'version',transaction.version);
end $$;
commit;
