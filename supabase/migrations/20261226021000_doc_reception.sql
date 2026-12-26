create table public.doc_reception_config(
 business_id uuid primary key references public.businesses, config jsonb not null, saved_at timestamptz default now()
);
create table public.doc_reception_threads(
 business_id uuid references public.businesses, phone text, state jsonb not null default '{}', human boolean not null default false,
 revision bigint not null default 1, deadline timestamptz, primary key(business_id,phone)
);
create table public.doc_reception_queue(
 id uuid primary key default gen_random_uuid(), business_id uuid references public.businesses, phone text, message uuid unique,
 created_at timestamptz default now(), status text default 'pending', simulation boolean not null
);
create index doc_pending on public.doc_reception_queue(created_at) where status='pending';
alter table public.doc_reception_config enable row level security;
alter table public.doc_reception_threads enable row level security;
alter table public.doc_reception_queue enable row level security;
revoke all on public.doc_reception_config,public.doc_reception_threads,public.doc_reception_queue from public,anon,authenticated;
grant all on public.doc_reception_config,public.doc_reception_threads,public.doc_reception_queue to service_role;

create function public.doc_reception_settings(b uuid, settings jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; stages jsonb;
begin
 if not private.assistant_manager(b) or not exists(select from public.businesses where id=b and plan='pro') then raise exception 'Plano Pro e gestão necessários'; end if;
 if settings is not null then
  if length(settings::text)>9500 or jsonb_typeof(settings)<>'object' or coalesce((settings->>'hours')::int,0) not between 1 and 48 or not exists(select from pg_timezone_names where name=settings->>'zone') then raise exception 'Configuração inválida';end if;
  insert into public.doc_reception_config(business_id,config) values(b,settings) on conflict(business_id) do update set config=excluded.config,saved_at=clock_timestamp();
 end if;
 select config into result from public.doc_reception_config where business_id=b;
 select value::jsonb into stages from public.business_state where business_id=b and state_key='state:CRM:stages';
 return jsonb_build_object('config',result,'stages',stages);
end $$;

create function public.doc_reception_control(b uuid, contact text, take_over boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h boolean;
begin
 if not private.module_allowed(b,'support') then raise exception 'Acesso negado';end if;
 if not exists(select from public.doc_reception_config where business_id=b and config->>'active'='true') then return null;end if;
 if take_over is not null then
  if not private.allowed_action(b,'support','create') or not exists(select from public.clinic_whatsapp_messages where business_id=b and recipient=contact) then raise exception 'Acesso negado';end if;
  insert into public.doc_reception_threads as t(business_id,phone,human) values(b,contact,take_over)
   on conflict(business_id,phone) do update set human=take_over,revision=t.revision+1,state=t.state-'pending',deadline=null;
  update public.doc_reception_queue set status='stopped' where business_id=b and phone=contact and status='pending';
 end if;
 select human into h from public.doc_reception_threads where business_id=b and phone=contact;
 return jsonb_build_object('human',coalesce(h,false));
end $$;

create function public.doc_reception_alerts(b uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.module_allowed(b,'tasks') or private.member_role(b) not in ('owner','admin','reception') then return '[]';end if;
 select jsonb_agg(jsonb_build_object('title',x->>'title','due',x->>'due','id',x->>'id')) into result
 from public.business_state s join public.doc_reception_config c using(business_id), lateral jsonb_array_elements(s.value::jsonb) x
 where s.business_id=b and s.state_key='state:Tarefas:cards' and x->>'source'='DOC IA'
 and x->>'stage'<>'Concluída' and x->>'due'<=((now() at time zone (c.config->>'zone'))::date)::text;
 return coalesce(result,'[]');
end $$;
revoke all on function public.doc_reception_settings(uuid,jsonb),public.doc_reception_control(uuid,text,boolean),public.doc_reception_alerts(uuid) from public,anon;
grant execute on function public.doc_reception_settings(uuid,jsonb),public.doc_reception_control(uuid,text,boolean),public.doc_reception_alerts(uuid) to authenticated;

create function private.doc_reception_incoming() returns trigger language plpgsql security definer set search_path='' as $$
declare sim boolean;
begin
 select w.dry_run into sim from public.doc_reception_config c join public.clinic_whatsapp_connections w using(business_id)
 join public.businesses b on b.id=c.business_id where c.business_id=new.business_id and c.config->>'active'='true'
 and w.phone_id=new.phone_id and b.plan='pro' and b.status='approved' and (b.trial_ends_at is null or b.trial_ends_at>now());
 if not found then return new;end if;
 if new.direction='inbound' and new.occurred_at>now()-interval '24 hours' then
  insert into public.doc_reception_threads(business_id,phone) values(new.business_id,new.recipient) on conflict do nothing;
  insert into public.doc_reception_queue(business_id,phone,message,simulation)
   select new.business_id,new.recipient,new.id,sim from public.doc_reception_threads where business_id=new.business_id and phone=new.recipient and not human on conflict do nothing;
 elsif new.direction='outbound' and coalesce(new.request_key,'') ~ '^(simulation:)?(reply|manual):' then
  update public.doc_reception_threads set human=true,revision=revision+1,deadline=null where business_id=new.business_id and phone=new.recipient;
 end if;
 return new;
end $$;
create trigger doc_reception_incoming after insert on public.clinic_whatsapp_messages for each row execute function private.doc_reception_incoming();
CREATE OR REPLACE FUNCTION public.clinic_whatsapp_virtual_welcome(business uuid, sender text, message_id text)
 RETURNS TABLE(recipient text, greeting text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.recipient,coalesce(nullif(btrim(t.value::jsonb #>> '{0,1}'),''),'Olá! Como podemos ajudar?')
  from public.clinic_whatsapp_messages m
  join public.business_state s on s.business_id=m.business_id and s.state_key='state:Atendimento:virtual-replies'
  left join public.business_state t on t.business_id=m.business_id and t.state_key='state:Atendimento:templates'
  where not exists(select from public.doc_reception_config c where c.business_id=business and c.config->>'active'='true') and m.business_id=business and m.phone_id=sender and m.provider_id=message_id and m.direction='inbound'
    and m.occurred_at>now()-interval '24 hours'
    and s.value::jsonb->'greeting'='true'::jsonb
    and not exists (
      select 1 from public.clinic_whatsapp_messages previous
      where previous.business_id=m.business_id and previous.phone_id=m.phone_id and previous.recipient=m.recipient
        and previous.direction='inbound' and previous.occurred_at>m.occurred_at-interval '24 hours'
        and (previous.occurred_at,previous.id)<(m.occurred_at,m.id)
    )
$function$
;
create function public.doc_reception_commit(b uuid, p text, rev bigint, job uuid, cfg jsonb, snapshot jsonb, changes jsonb, next_state jsonb, stop_ai boolean, close_case boolean, sim boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare k text; ver int; t public.doc_reception_threads; area text;
begin
 perform pg_advisory_xact_lock(hashtextextended(b::text,42));
 select * into t from public.doc_reception_threads where business_id=b and phone=p for update;
 if not found or t.human or t.revision<>rev then return false;end if;
 perform from public.doc_reception_config c join public.clinic_whatsapp_connections w using(business_id)
 join public.businesses org on org.id=b where c.business_id=b and c.config=cfg and cfg->>'active'='true' and w.dry_run=sim and org.plan='pro' and org.status='approved' and (org.trial_ends_at is null or org.trial_ends_at>now()) for share;
 if not found then return false;end if;
 if job is not null then
  update public.doc_reception_queue q set status='done' from public.clinic_whatsapp_messages m where q.id=job and q.business_id=b and q.phone=p and q.status='pending' and q.simulation=sim and m.id=q.message and m.occurred_at>now()-interval '24 hours';
  if not found then return false;end if;
 elsif exists(select from public.doc_reception_queue where business_id=b and phone=p and status='pending') then return false;
 end if;
 for k in select jsonb_object_keys(snapshot) order by 1 loop
  select version into ver from public.business_state where business_id=b and state_key=k for update;
  if coalesce(ver,0)<>(snapshot->>k)::int then raise exception 'stale';end if;
 end loop;
 for k in select jsonb_object_keys(changes) order by 1 loop
  area:=case k when 'gest-clients' then 'clients' when 'gest-agenda-events' then 'agenda' when 'state:Atendimento:contacts' then 'support' when 'state:Atendimento:messages' then 'support' when 'state:CRM:leads' then 'crm' when 'state:Tarefas:cards' then 'tasks' end;
  if area is null or not snapshot?k then raise exception 'key';end if;
  if k='gest-agenda-events' and sim and exists(select from public.clinic_whatsapp_connections where business_id=b and not dry_run) then raise exception 'mode';end if;
  insert into public.business_state(business_id,state_key,module,value) values(b,k,area,(changes->k)::text)
   on conflict(business_id,state_key) do update set value=excluded.value;
 end loop;
 update public.doc_reception_threads set revision=revision+1,human=stop_ai,state=next_state,
 deadline=case when stop_ai then null when close_case then now()+interval '1 day' else now()+make_interval(hours=>(cfg->>'hours')::int) end where business_id=b and phone=p;
 return true;
end $$;
create function public.doc_reception_meter(b uuid,r uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare cfg public.assistant_config; d date; m date; n int; today int;
begin
 perform pg_advisory_xact_lock(hashtextextended(b::text,45));
 select * into cfg from public.assistant_config where business_id=b;
 if cfg.enabled is false then return false;end if;
 d:=(now() at time zone coalesce(cfg.timezone,'America/Sao_Paulo'))::date;m:=date_trunc('month',d)::date;
 select count(*),count(*) filter(where local_day=d) into n,today from public.assistant_requests where business_id=b and local_month=m and kind='chat' and (status='succeeded' or (status='running' and lease_until>now()));
 if n>=coalesce(cfg.monthly_limit,300)+coalesce(cfg.extra_questions,0) or today>=coalesce(cfg.daily_limit,30) then return false;end if;
 insert into public.assistant_requests(business_id,id,kind,local_day,local_month,input_hash,status,lease_until) values(b,r,'chat',d,m,'doc-reception','running',now()+interval '2 minutes') on conflict do nothing;
 return found;
end $$;
revoke all on function public.doc_reception_commit(uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb,boolean,boolean,boolean),public.doc_reception_meter(uuid,uuid) from public,anon,authenticated;
grant execute on function public.doc_reception_commit(uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb,boolean,boolean,boolean),public.doc_reception_meter(uuid,uuid) to service_role;
select cron.schedule('doc-reception','* * * * *',$job$
 select net.http_post(url:=replace(endpoint.decrypted_secret,'/clinic-whatsapp','/doc-reception'),
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker.decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets worker,vault.decrypted_secrets endpoint
 where worker.name='docclin_limits_worker' and endpoint.name='docclin_seasonal_url'
 and endpoint.decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/clinic-whatsapp$'
 and (exists(select from public.doc_reception_queue where status='pending') or exists(select from public.doc_reception_threads where deadline<=now() and not human))
$job$);

