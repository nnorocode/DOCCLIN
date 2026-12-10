begin;
alter table public.clinical_records add column version integer not null default 1;
create table public.encounters (
 business_id uuid not null references public.businesses(id), id uuid not null,
 patient_id text not null, appointment_id text, data jsonb not null,
 registered_at timestamptz not null default now(), actor_id uuid not null default auth.uid() references auth.users(id),
 primary key(business_id,id), foreign key(business_id,patient_id) references public.clinical_records(business_id,patient_id)
);
create unique index encounters_appointment_unique on public.encounters(business_id,appointment_id) where appointment_id is not null;
create index encounters_patient_idx on public.encounters(business_id,patient_id,registered_at desc);
create index encounters_actor_idx on public.encounters(actor_id);
create table public.financial_transactions (
 business_id uuid not null references public.businesses(id), id text not null,
 source text not null check(source in ('manual','sale','clinical')),
 encounter_id uuid, amount_cents bigint not null check(amount_cents>=0),
 data jsonb not null check(jsonb_typeof(data)='object'), version integer not null default 1,
 updated_at timestamptz not null default now(), actor_id uuid not null default auth.uid() references auth.users(id),
 primary key(business_id,id), foreign key(business_id,encounter_id) references public.encounters(business_id,id)
);
create index financial_encounter_idx on public.financial_transactions(business_id,encounter_id);
create index financial_actor_idx on public.financial_transactions(actor_id);
create table public.inventory_movements (
 business_id uuid not null, id uuid primary key default gen_random_uuid(),
 encounter_id uuid not null, stock_id text not null, lot text not null, expiry date not null,
 quantity numeric(14,3) not null check(quantity>0), registered_at timestamptz not null default now(),
 actor_id uuid not null default auth.uid() references auth.users(id),
 foreign key(business_id,encounter_id) references public.encounters(business_id,id), unique(business_id,encounter_id,stock_id)
);
create index inventory_movements_encounter_idx on public.inventory_movements(business_id,encounter_id);
create index inventory_movements_actor_idx on public.inventory_movements(actor_id);
create table public.payment_events (
 business_id uuid not null, id uuid primary key default gen_random_uuid(), transaction_id text not null,
 installment integer not null, action text not null, registered_at timestamptz not null default now(),
 actor_id uuid not null default auth.uid() references auth.users(id),
 foreign key(business_id,transaction_id) references public.financial_transactions(business_id,id)
);
create index payment_events_transaction_idx on public.payment_events(business_id,transaction_id);
create index payment_events_actor_idx on public.payment_events(actor_id);

alter table public.encounters enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.encounters,public.financial_transactions,public.inventory_movements,public.payment_events from public,anon,authenticated;
grant select on public.encounters,public.financial_transactions,public.inventory_movements,public.payment_events to authenticated;
create policy encounters_read on public.encounters for select to authenticated using(private.module_allowed(business_id,'clinical'));
create policy financial_read on public.financial_transactions for select to authenticated using(private.module_allowed(business_id,'finance'));
create policy inventory_movements_read on public.inventory_movements for select to authenticated using(private.module_allowed(business_id,'inventory'));
create policy payment_events_read on public.payment_events for select to authenticated using(private.module_allowed(business_id,'finance'));
revoke insert,update on public.clinical_records from authenticated;

create or replace function private.clinical_stamp() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' then
  if new.business_id<>old.business_id or new.patient_id<>old.patient_id then raise exception 'Clinical record ownership is immutable'; end if;
  new.version:=old.version+1;
 end if;
 new.updated_at:=now();
 insert into public.audit_events(business_id,actor_id,action,record_id) values(new.business_id,auth.uid(),'clinical_record_saved',new.id);
 return new;
end $$;
drop trigger clinical_stamp on public.clinical_records;
create trigger clinical_stamp before insert or update on public.clinical_records for each row execute function private.clinical_stamp();

create function public.save_clinical_record(business uuid, patient text, document jsonb, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare existing public.clinical_records; result public.clinical_records;
begin
 if auth.uid() is null or not private.module_allowed(business,'clinical') then raise exception 'Permission denied'; end if;
 if document->>'patientId' is distinct from patient then raise exception 'Patient identity mismatch'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into existing from public.clinical_records where business_id=business and patient_id=patient for update;
 if coalesce(existing.version,0)<>expected_version then raise exception 'Registro alterado por outra pessoa. Recarregue antes de salvar.'; end if;
 if coalesce(document->'encounters','[]'::jsonb)<>coalesce(existing.data->'encounters','[]'::jsonb) then raise exception 'Finalized encounters require the workflow endpoint'; end if;
 if existing.id is null then
  if not exists(select 1 from public.business_state s,jsonb_array_elements(s.value::jsonb) c where s.business_id=business and s.state_key='gest-clients' and c->>'id'=patient) then raise exception 'Paciente não cadastrado nesta empresa.'; end if;
  insert into public.clinical_records(business_id,patient_id,data) values(business,patient,document) returning * into result;
 else update public.clinical_records set data=document where id=existing.id returning * into result;
 end if;
 return jsonb_build_object('data',result.data,'version',result.version);
end $$;

create function public.finalize_encounter(business uuid, patient text, document jsonb, encounter jsonb, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare clinical public.clinical_records; previous public.encounters; entry jsonb; stock jsonb; agenda jsonb; rows jsonb; row jsonb;
 consumptions jsonb:='{}'; stock_id text; quantity numeric; available numeric; amount bigint; parts integer; n integer;
 installments jsonb:='[]'; transaction jsonb; total numeric; gross numeric; cost numeric; discounted numeric;
 encounter_id uuid:=(encounter->>'id')::uuid; appointment text:=nullif(encounter->>'appointmentId','');
 due date; first_due date; key text; idx integer; line jsonb; today date; settings jsonb;
begin
 if auth.uid() is null or not private.module_allowed(business,'clinical') then raise exception 'Permission denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into previous from public.encounters where business_id=business and (id=encounter_id or (appointment is not null and appointment_id=appointment)) limit 1;
 if previous.id is not null then
  if previous.patient_id<>patient then raise exception 'Agendamento já vinculado a outro paciente.'; end if;
  select * into clinical from public.clinical_records where business_id=business and patient_id=patient;
  return jsonb_build_object('data',clinical.data,'version',clinical.version,'already_finalized',true);
 end if;
 select * into clinical from public.clinical_records where business_id=business and patient_id=patient for update;
 if clinical.id is null or clinical.version<>expected_version then raise exception 'Registro alterado por outra pessoa. Recarregue antes de finalizar.'; end if;
 if document->>'patientId'<>patient or coalesce(document->'encounters','[]')<>coalesce(clinical.data->'encounters','[]') then raise exception 'Invalid clinical snapshot'; end if;
 if coalesce(trim(encounter->>'service'),'')='' then raise exception 'Selecione o serviço realizado.'; end if;
 if coalesce(encounter->'coverage'->>'kind','')='Plano' and coalesce(trim(encounter->'coverage'->>'insurer'),'')='' then raise exception 'Informe o convênio.'; end if;
 select coalesce(value::jsonb,'{}') into settings from public.business_state where business_id=business and state_key='gest-business-settings';
 today:=(now() at time zone coalesce(nullif(settings->>'timezone',''),'America/Manaus'))::date;
 perform 1 from public.business_state where business_id=business and state_key in ('gest-agenda-events','gest-stock-records') order by state_key for update;
 select value::jsonb into agenda from public.business_state where business_id=business and state_key='gest-agenda-events';
 if appointment is not null and not exists(select 1 from jsonb_array_elements(coalesce(agenda,'[]')) a where a->>'id'=appointment and a->>'patientId'=patient and coalesce(a->>'status','pending') not in ('canceled','cancelled','completed')) then raise exception 'Agendamento inválido, cancelado ou já concluído.'; end if;
 select value::jsonb into stock from public.business_state where business_id=business and state_key='gest-stock-records';
 stock:=coalesce(stock,'[]');
 for entry in select * from jsonb_array_elements(coalesce(encounter->'order'->'materials','[]')) loop
  stock_id:=entry->>'id'; quantity:=(entry->>'quantity')::numeric;
  if stock_id is null or quantity<=0 or quantity<>round(quantity,3) then raise exception 'Quantidade de material inválida.'; end if;
  consumptions:=jsonb_set(consumptions,array[stock_id],to_jsonb(coalesce((consumptions->>stock_id)::numeric,0)+quantity));
 end loop;
 for entry in select * from jsonb_array_elements(coalesce(encounter->'products','[]')) loop
  stock_id:=entry->>'stockId';
  if stock_id is null then raise exception 'Selecione o produto e lote cadastrados no estoque.'; end if;
  if not consumptions ? stock_id then consumptions:=jsonb_set(consumptions,array[stock_id],to_jsonb(coalesce((entry->>'quantity')::numeric,1))); end if;
 end loop;
 for key in select jsonb_object_keys(consumptions) order by 1 loop
  select value,ordinality::integer-1 into row,idx from jsonb_array_elements(stock) with ordinality where value->>0=key;
  if row is null then raise exception 'Material não encontrado no estoque: %',key; end if;
  quantity:=(consumptions->>key)::numeric;
  if quantity<=0 then raise exception 'Quantidade de material inválida.'; end if;
  if coalesce(row->>7,'')='' or coalesce(row->>8,'')='' then raise exception 'Informe lote e validade do material %.',row->>1; end if;
  if (row->>8)::date<today then raise exception 'Lote vencido: %.',row->>1; end if;
  available:=replace(substring(row->>3 from '^\s*([0-9]+(?:[.,][0-9]+)?)'),',','.')::numeric;
  if available is null or available<quantity then raise exception 'Saldo insuficiente: %.',row->>1; end if;
  stock:=jsonb_set(stock,array[idx::text,'3'],to_jsonb((available-quantity)::text));
 end loop;
 parts:=coalesce((encounter->>'installments')::integer,1);
 if parts not between 1 and 12 then raise exception 'Número de parcelas inválido.'; end if;
 if jsonb_array_length(coalesce(encounter->'order'->'lines','[]'))>0 then
  gross:=0; cost:=0;
  for line in select * from jsonb_array_elements(encounter->'order'->'lines') loop
   if (line->>'quantity')::numeric<=0 or (line->>'price')::numeric<0 then raise exception 'Serviço com valor ou quantidade inválidos.'; end if;
   gross:=gross+(line->>'quantity')::numeric*(line->>'price')::numeric;
   cost:=cost+coalesce((line->>'cost')::numeric,0)*(line->>'quantity')::numeric;
  end loop;
  discounted:=coalesce((encounter->'order'->>'discount')::numeric,0);
  if discounted<0 or discounted>100 then raise exception 'Desconto inválido.'; end if;
  total:=round(gross*(1-discounted/100),2);
 else total:=round(coalesce((encounter->>'amount')::numeric,0),2); cost:=0;
 end if;
 if total<0 then raise exception 'Valor do atendimento inválido.'; end if;
 amount:=round(total*100); first_due:=today;
 encounter:=encounter||jsonb_build_object('amount',total,'date',today::text,'registeredAt',now(),'paymentStatus','pending','paidDates','{}'::jsonb,'cancelledInstallments','[]'::jsonb);
 insert into public.encounters(business_id,id,patient_id,appointment_id,data) values(business,encounter_id,patient,appointment,encounter);
 for key in select jsonb_object_keys(consumptions) loop
  select value into row from jsonb_array_elements(stock) where value->>0=key;
  insert into public.inventory_movements(business_id,encounter_id,stock_id,lot,expiry,quantity) values(business,encounter_id,key,row->>7,(row->>8)::date,(consumptions->>key)::numeric);
 end loop;
 if amount>0 then
  for n in 1..parts loop
   due:=least((date_trunc('month',first_due)::date+make_interval(months=>n-1)+make_interval(days=>extract(day from first_due)::integer-1))::date,(date_trunc('month',first_due)::date+make_interval(months=>n)-interval '1 day')::date);
   installments:=installments||jsonb_build_array(jsonb_build_object('id','CLIN-'||encounter_id||'-'||n,'transactionId','CLIN-'||encounter_id,'number',n,'total',parts,'amountCents',amount/parts+case when n=parts then amount%parts else 0 end,'dueDate',due::text,'status','pending'));
  end loop;
  transaction:=jsonb_build_object('id','CLIN-'||encounter_id,'description',encounter->>'service','kind','income','category','Atendimento clínico','source','clinical','customer',document->>'patientName','product',encounter->>'service','competenceDate',today::text,'grossCents',amount,'discountBps',0,'taxBps',0,'directCostCents',round(cost*100),'feeBps',round(coalesce((encounter->'order'->>'fee')::numeric,0)*100),'paymentMethod',encounter->>'paymentMethod','brand',encounter->>'cardBrand','installments',installments);
  insert into public.financial_transactions(business_id,id,source,encounter_id,amount_cents,data) values(business,'CLIN-'||encounter_id,'clinical',encounter_id,amount,transaction);
 end if;
 update public.clinical_records set data=(document-'draft')||jsonb_build_object('encounters',jsonb_build_array(encounter)||coalesce(clinical.data->'encounters','[]')) where id=clinical.id returning * into clinical;
 if appointment is not null then
  select jsonb_agg(case when a->>'id'=appointment then a||jsonb_build_object('status','completed') else a end) into agenda from jsonb_array_elements(agenda) a;
  update public.business_state set value=agenda::text where business_id=business and state_key='gest-agenda-events';
 end if;
 if consumptions<>'{}'::jsonb then update public.business_state set value=stock::text where business_id=business and state_key='gest-stock-records'; end if;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,auth.uid(),'encounter_finalized',encounter_id);
 return jsonb_build_object('data',clinical.data,'version',clinical.version,'already_finalized',false);
end $$;

create function public.save_finance_batch(business uuid, documents jsonb, versions jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare entry jsonb; existing public.financial_transactions; amount bigint; id text; installment jsonb; sum_parts bigint;
begin
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 for entry in select * from jsonb_array_elements(documents) loop
  id:=entry->>'id'; amount:=(entry->>'grossCents')::bigint;
  if id is null or length(id) not between 1 and 160 or amount is null or amount<0 or entry->>'kind' not in ('income','expense') or entry->>'source'<>'manual' then raise exception 'Lançamento financeiro inválido.'; end if;
  select * into existing from public.financial_transactions t where t.business_id=business and t.id=entry->>'id' for update;
  if existing.source is not null and existing.source<>'manual' then raise exception 'Lançamento automático deve ser alterado na origem.'; end if;
  if coalesce(existing.version,0)<>coalesce((versions->>id)::integer,0) then raise exception 'Registro financeiro alterado por outra pessoa.'; end if;
  if jsonb_array_length(entry->'installments') not between 1 and 24 then raise exception 'Parcelas inválidas.'; end if;
  if coalesce((entry->>'discountBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'taxBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'feeBps')::integer,-1) not between 0 and 10000 or coalesce((entry->>'directCostCents')::bigint,-1)<0 then raise exception 'Valores ou percentuais inválidos.'; end if;
  perform (entry->>'competenceDate')::date;
  sum_parts:=0;
  for installment in select * from jsonb_array_elements(entry->'installments') loop
   if (installment->>'amountCents')::bigint<0 or installment->>'status' not in ('pending','paid','cancelled') then raise exception 'Parcela inválida.'; end if;
   perform (installment->>'dueDate')::date; sum_parts:=sum_parts+(installment->>'amountCents')::bigint;
  end loop;
  if sum_parts<>amount-round(amount*(entry->>'discountBps')::numeric/10000) then raise exception 'Soma das parcelas diverge do valor líquido.'; end if;
  if existing.id is null then insert into public.financial_transactions(business_id,id,source,amount_cents,data) values(business,id,'manual',amount,entry);
  else update public.financial_transactions t set amount_cents=amount,data=entry,version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=business and t.id=entry->>'id'; end if;
  insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'finance_saved:'||id);
 end loop;
end $$;

create function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare transaction public.financial_transactions; installments jsonb; part jsonb; updated jsonb; number integer; today date; clinical public.clinical_records; payment_data jsonb;
begin
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 if action not in ('settle','cancel') then raise exception 'Invalid action'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into transaction from public.financial_transactions t where t.business_id=business and t.id=transaction_id for update;
 if transaction.id is null or transaction.version<>expected_version then raise exception 'Registro financeiro alterado por outra pessoa.'; end if;
 select value into part from jsonb_array_elements(transaction.data->'installments') where value->>'id'=installment_id;
 if part is null then raise exception 'Parcela não encontrada.'; end if;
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
revoke all on function public.save_clinical_record(uuid,text,jsonb,integer),public.finalize_encounter(uuid,text,jsonb,jsonb,integer),public.save_finance_batch(uuid,jsonb,jsonb),public.settle_financial_installment(uuid,text,text,text,integer) from public,anon;
grant execute on function public.save_clinical_record(uuid,text,jsonb,integer),public.finalize_encounter(uuid,text,jsonb,jsonb,integer),public.save_finance_batch(uuid,jsonb,jsonb),public.settle_financial_installment(uuid,text,text,text,integer) to authenticated;
commit;
