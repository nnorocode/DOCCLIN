create table private.limit_alert_reads (
 alert_id uuid references private.limit_alerts on delete cascade,
 user_id uuid references auth.users on delete cascade,
 read_at timestamptz not null default now(),
 primary key(alert_id,user_id)
);
alter table private.limit_alert_reads enable row level security;
revoke all on private.limit_alert_reads from public,anon,authenticated;
create index limit_feed_idx on private.limit_alerts(business_id,created_at desc);

create function private.plan_notifications(business uuid, seen uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(private.assistant_manager(business),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 if cardinality(seen)>0 then
   insert into private.limit_alert_reads(alert_id,user_id)
    select id,auth.uid() from private.limit_alerts where business_id=business and id=any(seen)
    on conflict do nothing;
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(feed) order by created_at desc,threshold desc),'[]') from
  (select a.id,a.created_at,a.resource,a.threshold,a.status='simulated' as simulated,r.read_at is null as unread
   from private.limit_alerts a left join private.limit_alert_reads r on r.alert_id=a.id and r.user_id=auth.uid()
   where a.business_id=business and a.created_at>now()-interval '90 days'
   order by a.created_at desc,a.threshold desc limit 60) feed);
end $$;
create function public.plan_notifications(business uuid, seen uuid[] default '{}') returns jsonb
language sql security invoker set search_path='' as $$select private.plan_notifications(business,seen)$$;
revoke all on function private.plan_notifications(uuid,uuid[]),public.plan_notifications(uuid,uuid[]) from public,anon;
grant execute on function private.plan_notifications(uuid,uuid[]),public.plan_notifications(uuid,uuid[]) to authenticated;
create or replace function private.check_limits(b uuid) returns void
language plpgsql security definer set search_path='' as $$
declare s jsonb; rec jsonb; level int; period date; simulated boolean; v numeric;
begin
 select coalesce(details->>'test_account','false')='true' into simulated from public.businesses
 where id=b and status='approved' and plan='pro' and (trial_ends_at is null or trial_ends_at>now());
 if not found then return; end if;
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
     select b,rec->>'label',level,period,case when not exists(select from private.limit_contacts where business_id=b) then 'bell_only' when simulated then 'simulated' else 'pending' end
     where not exists(select from private.limit_alerts where business_id=b and resource=rec->>'label' and cycle=period and threshold>=level)
     on conflict do nothing;
 end loop;
end $$;
create or replace function private.run_limit_alerts() returns void
language plpgsql security definer set search_path='' as $$
declare b uuid;
begin
 for b in select id from public.businesses where status='approved' and plan='pro' loop
   begin
     perform private.check_limits(b);
   exception when others then raise warning 'Limit check failed for % (%)',b,sqlstate;
   end;
 end loop;
end $$;
create or replace function private.limit_panel(business uuid, action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare test boolean; phone_value text;
begin
 if not coalesce(private.assistant_manager(business),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 select coalesce(details->>'test_account','false')='true' into test from public.businesses where id=business and plan='pro';
 if not found then raise exception 'Disponível no Pro.'; end if;
 if action='subscribe' then
   phone_value:=regexp_replace(coalesce(payload->>'phone',''),'[^0-9]','','g');
   if test then phone_value:='5500000000000'; end if;
   if not test and (phone_value!~'^55[1-9][0-9]{9,10}$' or payload->>'consent' is distinct from 'true') then raise exception 'Informe o WhatsApp com +55 e autorize os avisos.'; end if;
   insert into private.limit_contacts values(business,phone_value,auth.uid(),now())
   on conflict(business_id) do update set phone=excluded.phone,actor=auth.uid(),consent_at=now();
 elsif action='unsubscribe' then
   delete from private.limit_contacts where business_id=business;
   update private.limit_alerts set status='cancelled' where business_id=business and status='pending';
 elsif action='check' and test then perform private.check_limits(business);
 elsif action is distinct from 'read' then raise exception 'Ação inválida.'; end if;
 return jsonb_build_object('test',test,'phone',(select phone from private.limit_contacts where business_id=business),
 'alerts',coalesce((select jsonb_agg(to_jsonb(a)) from
   (select resource,threshold,status,created_at from private.limit_alerts where business_id=business and status not in ('cancelled','bell_only') order by created_at desc limit 3) a),'[]'));
end $$;
