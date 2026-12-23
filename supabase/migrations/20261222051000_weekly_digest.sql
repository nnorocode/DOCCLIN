create table private.weekly_digest (
 business_id uuid, user_id uuid, monday date, claimed_at timestamptz default now(),
 sent_at timestamptz, attempts int default 1,
 primary key(business_id,user_id,monday),
 foreign key (business_id,user_id) references private.account_options on delete cascade
);
alter table private.weekly_digest enable row level security;

create function private.weekly_eligible(at_time timestamptz)
returns table(b uuid,u uuid,week_start date,zone text,recipient text,clinic text)
language sql stable security definer set search_path='' as $$
 select o.business_id,o.user_id,local_time::date,z.tz,a.email::text,b.name::text
 from private.account_options o join public.businesses b on b.id=o.business_id
 join public.business_members m on m.user_id=o.user_id and m.business_id=b.id
 join auth.users a on a.id=m.user_id
 left join public.assistant_config cfg on cfg.business_id=b.id
 cross join lateral(select coalesce(cfg.timezone,o.zone) tz) z
 cross join lateral(select at_time at time zone z.tz local_time) t
 where o.weekly and m.active and m.role in ('owner','admin') and b.status='approved'
 and (b.trial_ends_at is null or b.trial_ends_at>at_time)
 and a.email_confirmed_at is not null and a.deleted_at is null and (a.banned_until is null or a.banned_until<=at_time)
 and extract(isodow from local_time)=1 and extract(hour from local_time)=8
$$;

create function public.claim_weekly_digest() returns jsonb language sql security definer set search_path='' as $$
 with targets as (
 select b,u,week_start from private.weekly_eligible(now()) t
 left join private.weekly_digest d on (d.business_id,d.user_id,d.monday)=(t.b,t.u,t.week_start)
 where d.monday is null or (sent_at is null and attempts<3 and claimed_at<now()-interval '9 minutes')
 order by attempts nulls first,b,u limit 30
 ), batch as (
 insert into private.weekly_digest as d(business_id,user_id,monday) select * from targets
 on conflict(business_id,user_id,monday) do update set attempts=d.attempts+1,claimed_at=now()
 where d.sent_at is null and d.attempts<3 and d.claimed_at<now()-interval '9 minutes'
 returning business_id,user_id,monday)
 select coalesce(jsonb_agg(to_jsonb(batch)),'[]'::jsonb) from batch
$$;

create function public.weekly_payload(biz uuid,person uuid,week date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target record; patients int; appointments int; done int; ledger jsonb;
begin
 select * into target from private.weekly_eligible(now()) t join private.weekly_digest d on (t.b,t.u,t.week_start)=(d.business_id,d.user_id,d.monday)
 where t.b=biz and t.u=person and t.week_start=week and d.sent_at is null;
 if not found then return null; end if;
 select count(*) into patients from public.business_state s cross join lateral jsonb_array_elements(s.value::jsonb) v
 where s.business_id=biz and s.state_key='gest-clients' and
 case when v->>'createdAt' ~ '^\d{4}-\d{2}-\d{2}' then ((v->>'createdAt')::timestamptz at time zone target.zone)::date between week-7 and week-1 else false end;
 select count(*) into appointments from public.business_state s cross join lateral jsonb_array_elements(s.value::jsonb) v
 where s.business_id=biz and s.state_key='gest-agenda-events' and coalesce(v->>'status','') not in ('canceled','cancelled')
 and v->>'date' between week::text and (week+6)::text;
 select count(*) into done from public.encounters where business_id=biz and (registered_at at time zone target.zone)::date between week-7 and week-1;
 select coalesce(jsonb_agg(jsonb_build_object('kind',data->>'kind','grossCents',data->'grossCents','directCostCents',data->'directCostCents',
 'taxBps',data->'taxBps','feeBps',data->'feeBps','discountBps',data->'discountBps','installments',parts.items)),'[]'::jsonb) into ledger
 from public.financial_transactions f cross join lateral(
 select jsonb_agg(jsonb_build_object('amountCents',p->'amountCents','dueDate',p->>'dueDate','settledAt',p->>'settledAt','status',p->>'status')) items
 from jsonb_array_elements(f.data->'installments') p
 
 ) parts where business_id=biz and coalesce(data->>'cancelled','false')<>'true' and parts.items is not null and exists(select from jsonb_array_elements(parts.items) p where p->>'settledAt' between (week-7)::text and (week-1)::text or p->>'dueDate' between week::text and (week+6)::text);
 return jsonb_build_object('email',target.recipient,'clinic',target.clinic,'patients',patients,'appointments',appointments,'done',done,
 'start',week-7,'end',week-1,'until',week+6,'ledger',ledger);
end $$;
create function public.sent_weekly_digest(biz uuid,person uuid,week date) returns void language sql security definer set search_path='' as $$
 update private.weekly_digest set sent_at=now() where business_id=biz and user_id=person and monday=week and sent_at is null
$$;
revoke all on function private.weekly_eligible(timestamptz),public.claim_weekly_digest(),public.weekly_payload(uuid,uuid,date),public.sent_weekly_digest(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.claim_weekly_digest(),public.weekly_payload(uuid,uuid,date),public.sent_weekly_digest(uuid,uuid,date) to service_role;
select cron.schedule('docclin-weekly','*/5 * * * *',$job$
 select net.http_post(url:=replace(endpoint.decrypted_secret,'/clinic-whatsapp','/weekly-digest'),
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker.decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets worker,vault.decrypted_secrets endpoint
 where worker.name='docclin_limits_worker' and endpoint.name='docclin_seasonal_url'
 and endpoint.decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/clinic-whatsapp$'
 and exists(select from private.weekly_eligible(now()))
$job$);
