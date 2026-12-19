-- Platform notifications never use a clinic's patient messaging credentials.
create table private.limit_contacts (
 business_id uuid primary key references public.businesses on delete cascade,
 phone text not null check(phone ~ '^[1-9][0-9]{9,14}$'),
 actor uuid not null, consent_at timestamptz not null default now()
);
create table private.limit_alerts (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
 resource text not null, threshold int not null, cycle date not null,
 created_at timestamptz not null default now(), status text not null default 'simulated',
 unique(business_id,resource,threshold,cycle)
);
alter table private.limit_contacts enable row level security;
alter table private.limit_alerts enable row level security;
revoke all on private.limit_contacts, private.limit_alerts from public,anon,authenticated;
create or replace function private.limit_snapshot(business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg public.assistant_config; allowance private.clinic_allowances; tier text; zone text;
 localday date; firstday date; cycle timestamptz; renew timestamptz;
 questions int; today_count int; ai_limit int; day_limit int; wa_used numeric; wa_limit numeric;
 user_count int; client_count int; item_count int; caps bigint[]; file_bytes bigint;
begin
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

revoke all on function private.limit_snapshot(uuid) from public,anon,authenticated;
create or replace function private.clinic_usage(business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.business_members m where m.business_id=business and m.user_id=auth.uid() and m.active)
 then raise exception 'Acesso negado' using errcode='42501'; end if;
 return private.limit_snapshot(business);
end $$;

create function private.check_limits(b uuid) returns void
language plpgsql security definer set search_path='' as $$
declare s jsonb; rec jsonb; level int; period date; simulated boolean; v numeric;
begin
 select coalesce(details->>'test_account','false')='true' into simulated from public.businesses
 where id=b and status='approved' and plan='pro' and (trial_ends_at is null or trial_ends_at>now());
 if not found or not exists(select from private.limit_contacts where business_id=b) then return; end if;
 s:=private.limit_snapshot(b);
 for rec in select value from jsonb_array_elements((s->'records')||jsonb_build_array(
    (s->'wa')||'{"label":"WhatsApp"}'::jsonb,(s->'ia')||'{"label":"IA"}'::jsonb))
 loop
   if rec->>'enabled'='false' or coalesce((rec->>'quota')::numeric,0)<=0 then continue; end if;
   v:=100*((rec->>'used')::numeric-coalesce((rec->>'extra')::numeric,0))/(rec->>'quota')::numeric;
   level:=case when v>=100 then 100 when v>=90 then 90 when v>=80 then 80 end;
   if level is null then continue; end if;
   period:=((s->>'renew')::timestamptz at time zone 'UTC')::date;
   insert into private.limit_alerts(business_id,resource,threshold,cycle,status)
     select b,rec->>'label',level,period,case when simulated then 'simulated' else 'pending' end
     where not exists(select from private.limit_alerts where business_id=b and resource=rec->>'label' and cycle=period and threshold>=level)
     on conflict do nothing;
 end loop;
end $$;
revoke all on function private.check_limits(uuid) from public,anon,authenticated;

create function private.limit_panel(business uuid, action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare test boolean; phone_value text;
begin
 if not coalesce(private.assistant_manager(business),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 select coalesce(details->>'test_account','false')='true' into test from public.businesses where id=business and plan='pro';
 if not found then raise exception 'Disponível no Pro.'; end if;
 if action='subscribe' then
   phone_value:=regexp_replace(coalesce(payload->>'phone',''),'[^0-9]','','g');
   if test then phone_value:='5500000000000'; end if;
   if (not test and phone_value!~'^55[1-9][0-9]{9,10}$') or payload->>'consent' is distinct from 'true' then raise exception 'Informe o WhatsApp com +55 e autorize os avisos.'; end if;
   insert into private.limit_contacts values(business,phone_value,auth.uid(),now())
   on conflict(business_id) do update set phone=excluded.phone,actor=auth.uid(),consent_at=now();
 elsif action='unsubscribe' then
   delete from private.limit_contacts where business_id=business;
   update private.limit_alerts set status='cancelled' where business_id=business and status='pending';
 elsif action='check' and test then perform private.check_limits(business);
 elsif action is distinct from 'read' then raise exception 'Ação inválida.'; end if;
 return jsonb_build_object('test',test,'phone',(select phone from private.limit_contacts where business_id=business),
 'alerts',coalesce((select jsonb_agg(to_jsonb(a)) from
   (select resource,threshold,status,created_at from private.limit_alerts where business_id=business and status<>'cancelled' order by created_at desc limit 3) a),'[]'));
end $$;
create function public.limit_panel(business uuid, action text, payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select private.limit_panel(business,action,payload) $$;
revoke all on function private.limit_panel(uuid,text,jsonb),public.limit_panel(uuid,text,jsonb) from public,anon;
grant execute on function private.limit_panel(uuid,text,jsonb),public.limit_panel(uuid,text,jsonb) to authenticated;

-- One dedicated platform worker. Real delivery requires independent opt-in
-- and an explicitly enabled sender, never the clinic's 9766 connection.
create function private.run_limit_alerts() returns void
language plpgsql security definer set search_path='' as $$
declare b uuid;
begin
 for b in select business_id from private.limit_contacts loop
   begin
     perform private.check_limits(b);
   exception when others then raise warning 'Limit check failed for % (%)',b,sqlstate;
   end;
 end loop;
end $$;
revoke all on function private.run_limit_alerts() from public,anon,authenticated;

create function public.claim_limit_alerts() returns table(alert_id uuid,recipient text,resource_name text,level_value int)
language sql security definer set search_path='' as $$
 with batch as (
 select a.id,c.phone from private.limit_alerts a join private.limit_contacts c using(business_id)
 join public.businesses b on b.id=a.business_id
 where a.status='pending' and a.created_at>=now()-interval '30 minutes' and c.consent_at<=a.created_at
 and b.status='approved' and b.plan='pro' and coalesce(b.details->>'test_account','false')='false'
 and (b.trial_ends_at is null or b.trial_ends_at>now()) and c.phone<>'5500000000000'
 and not exists(select from private.limit_alerts newer where newer.business_id=a.business_id
  and newer.resource=a.resource and newer.cycle=a.cycle and newer.threshold>a.threshold)
 order by a.created_at limit 20 for update of a skip locked)
 update private.limit_alerts a set status='processing' from batch where a.id=batch.id
 returning a.id,batch.phone,a.resource,a.threshold
$$;
create function public.finish_limit_alert(alert_id uuid,accepted boolean) returns void
language sql security definer set search_path='' as $$
 update private.limit_alerts set status=case when accepted then 'accepted' else 'failed' end
 where id=alert_id and status='processing'
$$;
revoke all on function public.claim_limit_alerts(),public.finish_limit_alert(uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_limit_alerts(),public.finish_limit_alert(uuid,boolean) to service_role;

select cron.schedule('docclin-limit-check','*/10 * * * *',$job$
 select private.run_limit_alerts();
 update private.limit_alerts set status='failed' where status in ('pending','processing') and created_at<now()-interval '30 minutes';
$job$);
select vault.create_secret(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'docclin_limits_worker');
create function public.limit_worker_authorized(credential text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from vault.decrypted_secrets where name='docclin_limits_worker' and decrypted_secret=credential)
$$;
revoke all on function public.limit_worker_authorized(text) from public,anon,authenticated;
grant execute on function public.limit_worker_authorized(text) to service_role;
select cron.schedule('docclin-limit-send','*/5 * * * *',$job$
 select net.http_post(url:=replace(endpoint.decrypted_secret,'/clinic-whatsapp','/limit-alerts'),
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker.decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets worker,vault.decrypted_secrets endpoint
 where worker.name='docclin_limits_worker' and endpoint.name='docclin_seasonal_url'
 and endpoint.decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/clinic-whatsapp$'
 and exists(select from private.limit_alerts where status='pending');
$job$);
