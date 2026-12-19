-- Same source for the sidebar, invitations and mutation guards.
create or replace function private.clinic_caps(business uuid) returns bigint[]
language sql stable security definer set search_path='' as $$
 select case plan when 'standard' then array[2,500,500,500000000]::bigint[]
   when 'plus' then array[5,2000,2000,null]::bigint[]
   when 'pro' then array[10,5000,2000,5000000000]
   else array[null,null,null,null]::bigint[] end
 from public.businesses where id=business
$$;
revoke all on function private.clinic_caps(uuid) from public,anon,authenticated;

create or replace function private.guard_clinic_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 b uuid; caps bigint[]; before_count bigint:=0; after_count bigint; incoming bigint;
 prior jsonb:='[]'; proposed jsonb; other_catalog jsonb;
begin
 if tg_table_schema='storage' then
   if new.bucket_id not in ('app-files','business-documents') then return new; end if;
   b:=split_part(new.name,'/',1)::uuid;
 else
   b:=new.business_id;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(b::text,0));
 caps:=private.clinic_caps(b);
 if tg_table_schema='storage' then
   if caps[4] is null then return new; end if;
   incoming:=(new.metadata->>'size')::bigint;
   if incoming is null and new.metadata is null then return new; end if;
   if incoming is null or incoming<0 then raise exception 'Tamanho do arquivo inválido.'; end if;
   if tg_op='UPDATE' and split_part(old.name,'/',1)=b::text then
     before_count:=coalesce((old.metadata->>'size')::bigint,0);
   end if;
   if incoming>before_count and (select coalesce(sum((metadata->>'size')::bigint),0)
     from storage.objects where split_part(name,'/',1)=b::text)+incoming-before_count>caps[4]
   then raise exception 'Limite de arquivos do plano excedido. Libere espaço antes de enviar.' using errcode='P4001'; end if;
 elsif tg_table_name='business_members' then
   if not new.active or caps[1] is null then return new; end if;
   if tg_op='UPDATE' and old.active and old.business_id=b then return new; end if;
   if (select count(*) from public.business_members where business_id=b and active)>=caps[1]
   then raise exception 'Limite de usuários ativos atingido. Desative um usuário antes de adicionar outro.' using errcode='P4001'; end if;
 else
   if new.value is null then return new; end if;
   if tg_op='UPDATE' and old.business_id=b and old.state_key=new.state_key then
     prior:=coalesce(old.value::jsonb,'[]'::jsonb);
   end if;
   proposed:=new.value::jsonb;
   if new.state_key='gest-clients' then
     if jsonb_array_length(proposed)>greatest(caps[2],jsonb_array_length(prior)) and caps[2] is not null
     then raise exception 'Limite de pacientes do plano atingido. Consulte Limites no menu lateral.' using errcode='P4001'; end if;
   elsif caps[3] is not null then
     select value::jsonb into other_catalog from public.business_state
       where business_id=b and state_key in ('gest-catalog-records','gest-priced-catalog') and state_key<>new.state_key;
     select count(distinct item->>0) filter(where src<>2),count(distinct item->>0) filter(where src<>1)
       into before_count,after_count
       from (values (1,prior),(2,proposed),(3,other_catalog)) lists(src,items)
       cross join lateral jsonb_array_elements(items) item
       where jsonb_typeof(item)='array' and jsonb_typeof(item->0)='string'
       and not jsonb_path_exists(item,'$[*] ? (@.type() != "string")');
     if after_count>greatest(caps[3],before_count)
     then raise exception 'Limite de produtos e serviços do plano atingido. Consulte Limites no menu lateral.' using errcode='P4001'; end if;
   end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_clinic_capacity() from public,anon,authenticated;
create trigger guard_clinic_records before insert or update on public.business_state
 for each row when (new.state_key in ('gest-clients','gest-catalog-records','gest-priced-catalog'))
 execute function private.guard_clinic_capacity();
create trigger guard_clinic_users before insert or update of active,business_id on public.business_members
 for each row execute function private.guard_clinic_capacity();
create trigger guard_clinic_files before insert or update of name,bucket_id,metadata on storage.objects
 for each row execute function private.guard_clinic_capacity();

create table if not exists private.invitation_attempts (
  business_id uuid not null references public.businesses(id),
  actor_id uuid not null references auth.users(id),
  attempted_at timestamptz not null default now()
);
create index if not exists invitation_attempts_window on private.invitation_attempts(business_id,actor_id,attempted_at);
revoke all on private.invitation_attempts from public,anon,authenticated;
create or replace function public.consume_invitation_quota(business uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_role text;
begin
  actor_role:=private.member_role(business);
  if actor is null or actor_role is null or actor_role not in ('owner','admin') then raise exception 'Permission denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended(business::text,0));
  if (select count(*) from public.business_members m where m.business_id=consume_invitation_quota.business and m.active)>=(private.clinic_caps(business))[1]
  then raise exception 'Limite de usuários ativos atingido.' using errcode='P4001'; end if;
  perform pg_advisory_xact_lock(hashtext(business::text || ':' || actor::text));
  delete from private.invitation_attempts where business_id=business and actor_id=actor and attempted_at < now()-interval '1 day';
  if (select count(*) from private.invitation_attempts where business_id=business and actor_id=actor and attempted_at > now()-interval '10 minutes')>=5
     or (select count(*) from private.invitation_attempts where business_id=business and actor_id=actor)>=20 then return false; end if;
  insert into private.invitation_attempts(business_id,actor_id) values(business,actor);
  return true;
end $$;
revoke all on function public.consume_invitation_quota(uuid) from public,anon;
grant execute on function public.consume_invitation_quota(uuid) to authenticated;

create or replace function private.clinic_usage(business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg public.assistant_config; allowance private.clinic_allowances; tier text; zone text;
 localday date; firstday date; cycle timestamptz; renew timestamptz;
 questions int; today_count int; ai_limit int; day_limit int; wa_used numeric; wa_limit numeric;
 user_count int; client_count int; item_count int; caps bigint[]; file_bytes bigint;
begin
 if not exists(select 1 from public.business_members m where m.business_id=business and m.user_id=auth.uid() and m.active)
 then raise exception 'Acesso negado' using errcode='42501'; end if;
 select plan into tier from public.businesses where id=business;
 select * into allowance from private.clinic_allowances where business_id=business;
 select * into cfg from public.assistant_config where business_id=business;
 zone:=coalesce(cfg.timezone,'America/Sao_Paulo');
 localday:=(now() at time zone zone)::date;
 firstday:=date_trunc('month',localday)::date;
 cycle:=firstday::timestamp at time zone zone;
 renew:=(firstday+interval '1 month') at time zone zone;
 ai_limit:=coalesce(cfg.monthly_limit,300);
 day_limit:=coalesce(cfg.daily_limit,30);
 select count(*),count(*) filter(where local_day=localday) into questions,today_count
 from public.assistant_requests where business_id=business and kind='chat' and local_month=firstday
 and (status='succeeded' or (status='running' and lease_until>now()));
 wa_limit:=case when tier='pro' then 500*0.0350+100*0.3217 end;
 select coalesce(sum(ch.amount),0) into wa_used from private.whatsapp_charges ch
 join public.clinic_whatsapp_messages m using(business_id,phone_id,provider_id)
 where ch.business_id=business and ch.delivered_at>=cycle and ch.delivered_at<renew
 and m.direction='outbound' and m.status not in ('failed','simulated');
 select count(*) into user_count from public.business_members where business_id=business and active;
 select coalesce(jsonb_array_length(value::jsonb),0) into client_count from public.business_state
 where business_id=business and state_key='gest-clients';
 select count(distinct (item->>0)) into item_count from public.business_state b
 cross join lateral jsonb_array_elements(b.value::jsonb) item
 where b.business_id=business and b.state_key in ('gest-catalog-records','gest-priced-catalog')
 and jsonb_typeof(item)='array' and jsonb_typeof(item->0)='string'
 and not jsonb_path_exists(item,'$[*] ? (@.type() != "string")');
 caps:=private.clinic_caps(business);
 if caps[4] is not null then
   select coalesce(sum((metadata->>'size')::bigint),0) into file_bytes
   from storage.objects where split_part(name,'/',1)=business::text;
 end if;
 return jsonb_build_object(
 'renew',renew,'dailyReset',(localday+1)::timestamp at time zone zone,
 'ia',jsonb_build_object('used',questions,'quota',ai_limit,'extra',coalesce(cfg.extra_questions,0),
   'daily',today_count,'dayLimit',day_limit,'enabled',coalesce(cfg.enabled,false)),
 'wa',jsonb_build_object('used',wa_used,'quota',wa_limit,'extra',coalesce(allowance.whatsapp_extra,0)),
 'records',jsonb_build_array(
   jsonb_build_object('label','Usuários','used',user_count,'quota',caps[1]),
   jsonb_build_object('label','Clientes','used',coalesce(client_count,0),'quota',caps[2]),
   jsonb_build_object('label','Catálogo','used',item_count,'quota',caps[3]))
   || case when caps[4] is not null then jsonb_build_array(
     jsonb_build_object('label','Arquivos','used',file_bytes,'quota',caps[4],'unit','bytes'))
   else '[]'::jsonb end);
end $$;
