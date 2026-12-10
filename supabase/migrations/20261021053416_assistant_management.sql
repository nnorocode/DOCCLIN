begin;
create function private.assistant_manager(business uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.business_members m join public.businesses b on b.id=m.business_id where m.business_id=business and m.user_id=auth.uid() and m.active and m.role in ('owner','admin') and b.status='approved' and (b.trial_ends_at is null or b.trial_ends_at>now()))
$$;
revoke all on function private.assistant_manager(uuid) from public,anon;
grant execute on function private.assistant_manager(uuid) to authenticated;
create table public.assistant_config (
 business_id uuid primary key references public.businesses(id), enabled boolean not null default false,
 timezone text not null default 'America/Sao_Paulo', daily_limit integer not null default 30 check(daily_limit between 1 and 1000),
 monthly_limit integer not null default 300 check(monthly_limit between 1 and 10000), extra_questions integer not null default 0 check(extra_questions>=0)
);
create table public.assistant_requests (
 business_id uuid not null references public.businesses(id), id uuid not null, actor_id uuid references auth.users(id),
 kind text not null check(kind in ('chat','insight')), local_day date not null, local_month date not null,
 question text check(length(question)<=2000), input_hash text not null, answer text,
 status text not null check(status in ('queued','running','succeeded','failed')),
 attempt integer not null default 1, lease_until timestamptz, created_at timestamptz not null default now(), completed_at timestamptz,
 input_tokens integer not null default 0, output_tokens integer not null default 0,
 cached_tokens integer not null default 0, error_code text, primary key(business_id,id)
);
create unique index assistant_daily_insight on public.assistant_requests(business_id,local_day) where kind='insight';
create index assistant_quota on public.assistant_requests(business_id,local_month,local_day,status) where kind='chat';
create index assistant_history on public.assistant_requests(business_id,actor_id,created_at desc) where kind='chat';
create index assistant_queue on public.assistant_requests(status,created_at) where kind='insight';
create index assistant_request_actor on public.assistant_requests(actor_id);
create table public.assistant_insights (
 business_id uuid not null references public.businesses(id), local_day date not null, generated_at timestamptz not null default now(),
 indicators jsonb not null default '{}'::jsonb check(jsonb_typeof(indicators)='object'),
 cards jsonb not null check(jsonb_typeof(cards)='array' and jsonb_array_length(cards)<=5),
 request_id uuid not null, primary key(business_id,local_day), foreign key(business_id,request_id) references public.assistant_requests(business_id,id)
);
create table public.assistant_attempts (
 business_id uuid not null, request_id uuid not null, attempt integer not null, kind text not null,
 status text not null, input_tokens integer not null default 0, output_tokens integer not null default 0, cached_tokens integer not null default 0,
 recorded_at timestamptz not null default now(), primary key(business_id,request_id,attempt),
 foreign key(business_id,request_id) references public.assistant_requests(business_id,id)
);
alter table public.assistant_config enable row level security;
alter table public.assistant_requests enable row level security;
alter table public.assistant_insights enable row level security;
alter table public.assistant_attempts enable row level security;
revoke all on public.assistant_config,public.assistant_requests,public.assistant_insights,public.assistant_attempts from public,anon,authenticated;
grant select on public.assistant_config,public.assistant_insights,public.assistant_requests to authenticated;
grant all on public.assistant_config,public.assistant_requests,public.assistant_insights,public.assistant_attempts to service_role;
create policy assistant_config_read on public.assistant_config for select to authenticated using(private.assistant_manager(business_id));
create policy assistant_cards_read on public.assistant_insights for select to authenticated using(private.assistant_manager(business_id));
create policy assistant_own_history on public.assistant_requests for select to authenticated using(private.assistant_manager(business_id) and actor_id=(select auth.uid()) and kind='chat');

create function public.assistant_status(business uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare config public.assistant_config; day date; month date; daily integer; monthly integer; insight jsonb;
begin
 if not private.assistant_manager(business) then raise exception 'Somente gestores ativos podem usar o Assistente.'; end if;
 select * into config from public.assistant_config where business_id=business;
 day:=(now() at time zone coalesce(config.timezone,'America/Sao_Paulo'))::date; month:=date_trunc('month',day)::date;
 select count(*) filter(where local_day=day), count(*) into daily,monthly from public.assistant_requests where business_id=business and kind='chat' and local_month=month and (status='succeeded' or (status='running' and lease_until>now()));
 select jsonb_build_object('cards',cards,'indicators',indicators,'generatedAt',generated_at,'day',local_day,'stale',local_day<>day) into insight from public.assistant_insights where business_id=business order by local_day desc limit 1;
 return jsonb_build_object('enabled',coalesce(config.enabled,false),'timezone',coalesce(config.timezone,'America/Sao_Paulo'),'dailyRemaining',greatest(0,coalesce(config.daily_limit,30)-daily),'monthlyRemaining',greatest(0,coalesce(config.monthly_limit,300)+coalesce(config.extra_questions,0)-monthly),'dailyLimit',coalesce(config.daily_limit,30),'monthlyLimit',coalesce(config.monthly_limit,300)+coalesce(config.extra_questions,0),'dailyReset',((day+1)::timestamp at time zone coalesce(config.timezone,'America/Sao_Paulo')),'monthlyReset',((month+interval '1 month')::timestamp at time zone coalesce(config.timezone,'America/Sao_Paulo')),'insight',insight);
end $$;

create function public.reserve_assistant_question(business uuid,request_id uuid,question text) returns jsonb language plpgsql security definer set search_path='' as $$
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
  return jsonb_build_object('reserved',false,'status',existing.status,'answer',existing.answer);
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
 return jsonb_build_object('reserved',true,'status','running');
end $$;

-- Only numerical aggregates leave the database. No descriptions, names, contact
-- fields, record JSON, clinical data, documents or user-provided category labels.
create function public.assistant_context(business uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare zone text; day date; month date; finance jsonb; counts jsonb; agenda_count integer; stock_count integer; sales_count integer; leads integer; contacts integer;
begin
 select timezone into zone from public.assistant_config where business_id=business;
 day:=(now() at time zone coalesce(zone,'America/Sao_Paulo'))::date; month:=date_trunc('month',day)::date;
 select jsonb_build_object('revenueCents',coalesce(sum((data->>'grossCents')::bigint) filter(where data->>'kind'='income'),0),'expenseCents',coalesce(sum((data->>'grossCents')::bigint) filter(where data->>'kind'='expense'),0),'feesCents',coalesce(sum(round((data->>'grossCents')::numeric*(1-coalesce((data->>'discountBps')::numeric,0)/10000)*coalesce((data->>'feeBps')::numeric,0)/10000)) filter(where data->>'kind'='income'),0),'discountCents',coalesce(sum(round((data->>'grossCents')::numeric*coalesce((data->>'discountBps')::numeric,0)/10000)) filter(where data->>'kind'='income'),0),'taxCents',coalesce(sum(round((data->>'grossCents')::numeric*(1-coalesce((data->>'discountBps')::numeric,0)/10000)*coalesce((data->>'taxBps')::numeric,0)/10000)) filter(where data->>'kind'='income'),0),'directCostsCents',coalesce(sum((data->>'directCostCents')::bigint),0),'transactionCount',count(*)) into finance from public.financial_transactions where business_id=business and coalesce((data->>'cancelled')::boolean,false)=false and (data->>'competenceDate')::date between month and day;
 select jsonb_build_object('receivableCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='income' and p->>'status'<>'paid'),0),'payableCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='expense' and p->>'status'<>'paid'),0),'receivedCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='income' and (p->>'settledAt')::date between month and day),0),'paidExpensesCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='expense' and p->>'status'='paid' and (p->>'settledAt')::date between month and day),0),'next30ReceivableCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='income' and p->>'status'<>'paid' and (p->>'dueDate')::date between day and day+30),0),'next30PayableCents',coalesce(sum((p->>'amountCents')::bigint) filter(where t.data->>'kind'='expense' and p->>'status'<>'paid' and (p->>'dueDate')::date between day and day+30),0),'commissionsPendingCents',coalesce(sum((p->>'amountCents')::bigint) filter(where (t.data ? 'clinicalCommissionId' or t.data ? 'commissionOriginId') and p->>'status'<>'paid'),0),'overdueCents',coalesce(sum((p->>'amountCents')::bigint) filter(where p->>'status'<>'paid' and (p->>'dueDate')::date<day),0)) into counts from public.financial_transactions t cross join lateral jsonb_array_elements(t.data->'installments') p where t.business_id=business and not coalesce((t.data->>'cancelled')::boolean,false) and p->>'status'<>'cancelled';
 select coalesce(jsonb_array_length(value::jsonb),0) into agenda_count from public.business_state where business_id=business and state_key='gest-agenda-events';
 select coalesce(jsonb_array_length(value::jsonb),0) into stock_count from public.business_state where business_id=business and state_key='gest-stock-records';
 select coalesce(jsonb_array_length(value::jsonb),0) into sales_count from public.business_state where business_id=business and state_key='state:Vendas:records';
 select coalesce(jsonb_array_length(value::jsonb),0) into leads from public.business_state where business_id=business and state_key='state:CRM:leads';
 select coalesce(jsonb_array_length(value::jsonb),0) into contacts from public.business_state where business_id=business and state_key='state:Atendimento:contacts';
 return jsonb_build_object('period',jsonb_build_object('from',month,'to',day,'timezone',coalesce(zone,'America/Sao_Paulo')),'finance',finance||counts,'operations',jsonb_build_object('agendaRecords',coalesce(agenda_count,0),'stockItems',coalesce(stock_count,0),'salesRecords',coalesce(sales_count,0),'crmLeads',coalesce(leads,0),'conversationContacts',coalesce(contacts,0)),'limitations',jsonb_build_array('Somente dados informados no sistema; ausência de registro não comprova ausência de atividade.','Contagens operacionais abrangem o cadastro disponível; valores financeiros indicam os períodos informados.','Sem identificação de pessoas, prontuários, conteúdo de mensagens ou documentos.'));
end $$;

create function public.finish_assistant_request(business uuid,request_id uuid,attempt_number integer,result jsonb,usage jsonb,error_code text default null) returns void language plpgsql security definer set search_path='' as $$
declare item public.assistant_requests; card jsonb; success boolean:=error_code is null;
begin
 perform pg_advisory_xact_lock(hashtextextended(business::text,1));
 select * into item from public.assistant_requests r where r.business_id=business and r.id=request_id for update;
 if item.id is not null and item.status in ('succeeded','failed') and item.attempt=attempt_number then return; end if;
 if item.id is null or item.status<>'running' or item.attempt<>attempt_number then raise exception 'Execução inválida ou já encerrada.'; end if;
 if item.lease_until<now() then success:=false; error_code:='expired'; end if;
 if success then
  if item.kind='chat' and (length(result->>'answer') not between 1 and 12000 or result->>'answer' is null) then raise exception 'Resposta inválida.'; end if;
  if item.kind='insight' then
   if jsonb_typeof(result->'cards') is distinct from 'array' or jsonb_array_length(result->'cards')>5 then raise exception 'Cards inválidos.'; end if;
   for card in select * from jsonb_array_elements(result->'cards') loop
    if coalesce(length(card->>'title'),0) not between 1 and 160 or coalesce(length(card->>'detail'),0) not between 1 and 800 or coalesce(card->>'priority','') not in ('Alta','Média','Baixa') or coalesce(card->>'view','') not in ('Financeiro','Agenda','Estoque','Vendas','CRM','Atendimento') or jsonb_typeof(card->'evidence') is distinct from 'array' then raise exception 'Card inválido.'; end if;
   end loop;
   insert into public.assistant_insights(business_id,local_day,cards,indicators,request_id) values(business,item.local_day,result->'cards',coalesce(result->'indicators','{}'),request_id);
  end if;
 end if;
 update public.assistant_requests r set status=case when success then 'succeeded' else 'failed' end, answer=case when success and item.kind='chat' then result->>'answer' else null end,completed_at=now(),input_tokens=greatest(0,coalesce((usage->>'input_tokens')::integer,0)),output_tokens=greatest(0,coalesce((usage->>'output_tokens')::integer,0)),cached_tokens=greatest(0,coalesce((usage->'input_tokens_details'->>'cached_tokens')::integer,0)),error_code=left(finish_assistant_request.error_code,80) where r.business_id=business and r.id=request_id;
 insert into public.assistant_attempts(business_id,request_id,attempt,kind,status,input_tokens,output_tokens,cached_tokens) select business,id,attempt,kind,status,input_tokens,output_tokens,cached_tokens from public.assistant_requests r where r.business_id=business and r.id=request_id;
end $$;

create function public.claim_assistant_jobs() returns setof public.assistant_requests language plpgsql security definer set search_path='' as $$
begin
 -- A global single worker lease keeps the initial low-throughput provider tier safe.
 perform pg_advisory_xact_lock(hashtextextended('docclin-assistant-worker',0));
 if exists(select 1 from public.assistant_requests where kind='insight' and status='running' and lease_until>now()) then return; end if;
 with expired as (update public.assistant_requests set status='failed',error_code='expired',completed_at=now() where status='running' and lease_until<now() returning *) insert into public.assistant_attempts(business_id,request_id,attempt,kind,status,input_tokens,output_tokens,cached_tokens) select business_id,id,attempt,kind,status,input_tokens,output_tokens,cached_tokens from expired on conflict do nothing;
 insert into public.assistant_requests(business_id,id,kind,local_day,local_month,input_hash,status)
 select c.business_id,gen_random_uuid(),'insight',(now() at time zone c.timezone)::date,date_trunc('month',now() at time zone c.timezone)::date,'daily','queued' from public.assistant_config c join public.businesses b on b.id=c.business_id where c.enabled and b.status='approved' and (b.trial_ends_at is null or b.trial_ends_at>now()) on conflict do nothing;
 return query update public.assistant_requests r set status='running',lease_until=now()+interval '2 minutes',attempt=case when r.status='failed' then r.attempt+1 else r.attempt end where (r.business_id,r.id) in (select q.business_id,q.id from public.assistant_requests q join public.assistant_config c on c.business_id=q.business_id where q.kind='insight' and c.enabled and q.local_day=(now() at time zone c.timezone)::date and (q.status='queued' or (q.status='failed' and q.attempt<2 and q.completed_at<now()-interval '10 minutes')) order by q.created_at limit 1 for update of q skip locked) returning r.*;
end $$;
revoke all on function public.assistant_status(uuid),public.reserve_assistant_question(uuid,uuid,text),public.assistant_context(uuid),public.finish_assistant_request(uuid,uuid,integer,jsonb,jsonb,text),public.claim_assistant_jobs() from public,anon,authenticated;
grant execute on function public.assistant_status(uuid),public.reserve_assistant_question(uuid,uuid,text) to authenticated;
grant execute on function public.assistant_context(uuid),public.finish_assistant_request(uuid,uuid,integer,jsonb,jsonb,text),public.claim_assistant_jobs() to service_role;
commit;
