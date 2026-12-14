begin;

create or replace function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer, payment_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare transaction public.financial_transactions; installments jsonb; part jsonb; updated jsonb; number integer; today date; settled_on date; clinical public.clinical_records; payment_data jsonb;
begin
 if expected_version is null or expected_version<0 then raise exception 'Informe uma versão válida.'; end if;
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if action is null or action not in ('settle','cancel','reopen') then raise exception 'Invalid action'; end if;
 today := (now() at time zone 'America/Manaus')::date;
 if payment_date is not null and (action <> 'settle' or not isfinite(payment_date) or payment_date > today) then
  raise exception 'Informe uma data de pagamento válida, até hoje.';
 end if;
 settled_on := coalesce(payment_date,today);
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into transaction from public.financial_transactions t where t.business_id=business and t.id=transaction_id for update;
 if transaction.id is null or transaction.version<>expected_version then raise exception 'Registro financeiro alterado por outra pessoa.'; end if;
 if coalesce((transaction.data->>'cancelled')::boolean,false) then raise exception 'Lançamento cancelado.'; end if;
 select value into part from jsonb_array_elements(transaction.data->'installments') where value->>'id'=installment_id;
 if part is null then raise exception 'Parcela não encontrada.'; end if;
 if action='settle' and part->>'status'='paid' then return jsonb_build_object('data',transaction.data,'version',transaction.version); end if;
 if action='settle' and part->>'status'='cancelled' then raise exception 'Parcela cancelada.'; end if;
 number:=(part->>'number')::integer;
 updated:=case when action='settle' then part||jsonb_build_object('status','paid','settledAt',settled_on::text)
 when action='reopen' or part->>'status'='paid' then (part-'settledAt')||jsonb_build_object('status','pending') else (part-'settledAt')||jsonb_build_object('status','cancelled') end;
 select jsonb_agg(case when value->>'id'=installment_id then updated else value end) into installments from jsonb_array_elements(transaction.data->'installments');
 update public.financial_transactions t set data=t.data||jsonb_build_object('installments',installments),version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=business and t.id=transaction_id returning * into transaction;
 if transaction.encounter_id is not null and transaction.data ? 'clinicalCommissionId' then
  select r.* into clinical from public.clinical_records r join public.encounters e on e.business_id=r.business_id and e.patient_id=r.patient_id where e.business_id=business and e.id=transaction.encounter_id for update of r;
  select jsonb_agg(case when value->>'id'=transaction.encounter_id::text then jsonb_set(value,'{payment,commissions}',(select jsonb_agg(case when c->>'id'=transaction.data->>'clinicalCommissionId' then (c-'paidAt')||jsonb_build_object('cancelled',updated->>'status'='cancelled')||case when updated->>'status'='paid' then jsonb_build_object('paidAt',settled_on::text) else '{}'::jsonb end else c end) from jsonb_array_elements(value->'payment'->'commissions') c)) else value end) into payment_data from jsonb_array_elements(clinical.data->'encounters');
  update public.clinical_records set data=clinical.data||jsonb_build_object('encounters',payment_data) where id=clinical.id;
  update public.encounters e set data=(select value from jsonb_array_elements(payment_data) where value->>'id'=transaction.encounter_id::text) where e.business_id=business and e.id=transaction.encounter_id;
 elsif transaction.encounter_id is not null then
  select r.* into clinical from public.clinical_records r join public.encounters e on e.business_id=r.business_id and e.patient_id=r.patient_id where e.business_id=business and e.id=transaction.encounter_id for update of r;
  select jsonb_agg(case when value->>'id'=transaction.encounter_id::text then
   value||jsonb_build_object('paidDates',case when action='settle' then coalesce(value->'paidDates','{}')||jsonb_build_object(number::text,settled_on::text) else coalesce(value->'paidDates','{}')-number::text end,
   'cancelledInstallments',coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(value->'cancelledInstallments','[]')) v where v::text<>number::text),'[]')||case when updated->>'status'='cancelled' then jsonb_build_array(number) else '[]'::jsonb end)
   else value end) into payment_data from jsonb_array_elements(clinical.data->'encounters');
  update public.clinical_records set data=clinical.data||jsonb_build_object('encounters',payment_data) where id=clinical.id;
  update public.encounters e set data=(select value from jsonb_array_elements(payment_data) where value->>'id'=transaction.encounter_id::text) where e.business_id=business and e.id=transaction.encounter_id;
 end if;
 insert into public.payment_events(business_id,transaction_id,installment,action) values(business,transaction_id,number,action);
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'finance_'||action||':'||transaction_id||':'||installment_id);
 return jsonb_build_object('data',transaction.data,'version',transaction.version);
end $$;
revoke all on function public.settle_financial_installment(uuid,text,text,text,integer,date) from public, anon;
grant execute on function public.settle_financial_installment(uuid,text,text,text,integer,date) to authenticated;

create or replace function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer) returns jsonb
language sql security invoker set search_path='' as $$
 select public.settle_financial_installment(business,transaction_id,installment_id,action,expected_version,null::date);
$$;

commit;
