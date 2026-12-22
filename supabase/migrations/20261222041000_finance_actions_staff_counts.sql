CREATE OR REPLACE FUNCTION private.save_finance_batch_v1(business uuid, documents jsonb, versions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare entry jsonb; existing public.financial_transactions; amount bigint; id text; installment jsonb; sum_parts bigint;
begin
 if jsonb_typeof(documents) is distinct from 'array' or jsonb_typeof(versions) is distinct from 'object' then raise exception 'Dados financeiros inválidos.'; end if;
 if auth.uid() is null or not private.module_allowed(business,'finance') then raise exception 'Permission denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 for entry in select * from jsonb_array_elements(documents) loop
  id:=entry->>'id'; amount:=(entry->>'grossCents')::bigint;
  if id is null or length(id) not between 1 and 160 or amount is null or amount<0 or coalesce(entry->>'kind','') not in ('income','expense') or entry->>'source' is distinct from 'manual' then raise exception 'Lançamento financeiro inválido.'; end if;
  select * into existing from public.financial_transactions t where t.business_id=business and t.id=entry->>'id' for update;
  if not private.allowed_action(business,'finance',case when existing.id is null then 'create' else 'edit' end)
    then raise exception 'Seu perfil não permite esta alteração.' using errcode='42501'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer, payment_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare transaction public.financial_transactions; installments jsonb; part jsonb; updated jsonb; number integer; today date; settled_on date; clinical public.clinical_records; payment_data jsonb;
begin
 if expected_version is null or expected_version<0 then raise exception 'Informe uma versão válida.'; end if;
 if auth.uid() is null or not private.allowed_action(business,'finance',case when action='cancel' then 'delete' else 'edit' end) then raise exception 'Permission denied'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.register_manual_commission(business uuid, commission_id uuid, source_id text, professional text, rate numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare source public.financial_transactions; existing public.financial_transactions; amount bigint; base bigint; tx jsonb; ledger_id text:='COMMISSION-'||commission_id; today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if auth.uid() is null or not private.allowed_action(business,'finance','create') then raise exception 'Permission denied'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.reserve_assistant_question(business uuid, request_id uuid, question text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare status jsonb; existing public.assistant_requests; client jsonb; day date;
begin
 if request_id is null or question is null or length(trim(question)) not between 1 and 2000 then raise exception 'Pergunta inválida (máximo 2.000 caracteres).'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,1));
 status:=public.assistant_status(business);
 select * into existing from public.assistant_requests r where r.business_id=business and r.id=request_id;
 if existing.id is not null then
  if existing.actor_id is distinct from auth.uid() or existing.input_hash<>md5(question) then raise exception 'Identificador já utilizado.'; end if;
  if existing.status='running' and existing.lease_until<now() then
   update public.assistant_requests r set status='failed',error_code='expired',completed_at=now() where r.business_id=business and r.id=request_id;
   insert into public.assistant_attempts(business_id,request_id,attempt,kind,status) values(business,request_id,existing.attempt,existing.kind,'failed') on conflict do nothing;
   existing.status:='failed';
  end if;
  return jsonb_build_object('reserved',false,'status',existing.status,'answer',case when (status->>'management')::boolean then existing.answer end);
 end if;
 if not (status->>'enabled')::boolean then raise exception 'A IA ainda aguarda ativação.'; end if;
 if (status->>'dailyRemaining')::integer=0 or (status->>'monthlyRemaining')::integer=0 then return jsonb_build_object('reserved',false,'status','limit','quota',status); end if;
 -- Management questions must not carry client identifiers or clinical records.
 if question ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\m[0-9]{3}[. -]?[0-9]{3}[. -]?[0-9]{3}[- ]?[0-9]{2}\M|\m[0-9]{10,14}\M' then raise exception 'Remova dados pessoais da pergunta.'; end if;
 for client in select clients.value from public.business_state s,jsonb_array_elements(s.value::jsonb) clients where s.business_id=business and s.state_key='gest-clients' loop
  if (length(trim(client->>'name'))>=3 and strpos(lower(question),lower(trim(client->>'name')))>0) or (length(client->>'email')>=3 and strpos(lower(question),lower(client->>'email'))>0) then raise exception 'Faça perguntas sobre indicadores agregados, sem identificar pacientes.'; end if;
 end loop;
 day:=(now() at time zone (status->>'timezone'))::date;
 insert into public.assistant_requests(business_id,id,actor_id,kind,local_day,local_month,question,input_hash,status,lease_until) values(business,request_id,auth.uid(),'chat',day,date_trunc('month',day)::date,trim(question),md5(question),'running',now()+interval '2 minutes');
 return jsonb_build_object('reserved',true,'status','running','management',status->'management',
   'operations', (select coalesce(jsonb_object_agg(k.metric,jsonb_array_length(s.value::jsonb)),'{}'::jsonb)
     from (values ('agenda','gest-agenda-events','agendaRecords'),('clients','gest-clients','patientCount'),
       ('inventory','gest-stock-records','stockItems'),('crm','state:CRM:leads','crmLeads'),
       ('support','state:Atendimento:contacts','conversationContacts'),('tasks','state:Tarefas:cards','taskCount')) k(module,key,metric)
     join public.business_state s on s.business_id=business and s.module=k.module and s.state_key=k.key
     where private.module_allowed(business,k.module) and jsonb_typeof(s.value::jsonb)='array'));
end $function$;
