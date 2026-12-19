create table private.clinic_allowances(
 business_id uuid primary key references public.businesses on delete cascade,
 storage_bytes bigint check(storage_bytes>0), extra_bytes bigint not null default 0 check(extra_bytes>=0),
 whatsapp_extra numeric(14,4) not null default 0 check(whatsapp_extra>=0)
);
create table private.whatsapp_charges(
 business_id uuid not null references public.businesses on delete cascade,
 phone_id text not null, provider_id text not null, delivered_at timestamptz not null,
 category text not null, amount numeric(10,4) not null,
 primary key(business_id,phone_id,provider_id)
);
alter table private.clinic_allowances enable row level security;
alter table private.whatsapp_charges enable row level security;
revoke all on private.clinic_allowances, private.whatsapp_charges from public,anon,authenticated;
create index whatsapp_charge_cycle on private.whatsapp_charges(business_id,delivered_at);

-- Record a priced delivery once, even when a read receipt arrives first.
create function private.capture_charge(event jsonb,arrival timestamptz) returns void
language sql security definer set search_path='' as $$
 insert into private.whatsapp_charges(business_id,phone_id,provider_id,delivered_at,category,amount)
 select distinct on (c.business_id,c.phone_id,s->>'id') c.business_id,c.phone_id,s->>'id',
   case when s->>'timestamp' ~ '^[0-9]{10}$' then to_timestamp((s->>'timestamp')::double precision) else arrival end,
   lower(s#>>'{pricing,category}'),
   case lower(s#>>'{pricing,category}') when 'utility' then 0.0350 else 0.3217 end
 from jsonb_array_elements(case when jsonb_typeof(event->'entry')='array' then event->'entry' else '[]'::jsonb end) e
 cross join lateral jsonb_array_elements(case when jsonb_typeof(e->'changes')='array' then e->'changes' else '[]'::jsonb end) ch
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ch#>'{value,statuses}')='array' then ch#>'{value,statuses}' else '[]'::jsonb end) s
 join public.clinic_whatsapp_connections c on c.account_id=e->>'id' and c.phone_id=ch#>>'{value,metadata,phone_number_id}'
 where ch->>'field'='messages' and length(s->>'id') between 1 and 512
 and s->>'status' in ('delivered','read')
 and lower(s#>>'{pricing,category}') in ('marketing','utility')
 and coalesce(s#>>'{pricing,type}'='regular',s#>>'{pricing,billable}'='true',false)
 and coalesce(s#>>'{pricing,billable}','true')<>'false'
 order by c.business_id,c.phone_id,s->>'id',4
 on conflict(business_id,phone_id,provider_id) do update set delivered_at=least(excluded.delivered_at,private.whatsapp_charges.delivered_at)
$$;
create function private.capture_charge_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.capture_charge(new.payload,new.received_at);
 return new;
end $$;
revoke all on function private.capture_charge(jsonb,timestamptz),private.capture_charge_trigger() from public,anon,authenticated;
create trigger clinic_capture_charge after insert on public.whatsapp_webhook_inbox
 for each row execute function private.capture_charge_trigger();
select private.capture_charge(payload,received_at) from public.whatsapp_webhook_inbox where payload::text like '%pricing%';

create function private.clinic_usage(business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg public.assistant_config; allowance private.clinic_allowances; tier text; zone text;
 localday date; firstday date; cycle timestamptz; renew timestamptz;
 questions int; today_count int; ai_limit int; day_limit int; wa_used numeric; wa_limit numeric;
 used_bytes bigint; files bigint;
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
 select coalesce(sum((metadata->>'size')::bigint),0) into files from storage.objects
 where split_part(name,'/',1)=business::text;
 -- Logical application data, excluding shared indexes, free disk space and system overhead.
 select coalesce(sum(bytes),0)+files into used_bytes from (
 select pg_column_size(to_jsonb(b)) as bytes from public.businesses b where id=business
 union all select pg_column_size(to_jsonb(r)) from public.business_state r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.audit_events r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.business_records r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.module_permissions r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.business_members r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.financial_transactions r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.encounters r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.inventory_movements r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.payment_events r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinical_records r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.business_state_history r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.marketplace_quotes r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clock_devices r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clock_events r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.assistant_config r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.assistant_requests r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.assistant_insights r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.assistant_attempts r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.work_order_completions r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinic_whatsapp_custom_automations r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinic_whatsapp_connections r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinic_whatsapp_agenda_events r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinic_whatsapp_messages r where r.business_id=business
 union all select pg_column_size(to_jsonb(r)) from public.clinic_whatsapp_templates r where r.business_id=business
 ) rows_used;
 return jsonb_build_object(
 'renew',renew,'dailyReset',(localday+1)::timestamp at time zone zone,
 'ia',jsonb_build_object('used',questions,'quota',ai_limit,'extra',coalesce(cfg.extra_questions,0),
   'daily',today_count,'dayLimit',day_limit,'enabled',coalesce(cfg.enabled,false)),
 'wa',jsonb_build_object('used',wa_used,'quota',wa_limit,'extra',coalesce(allowance.whatsapp_extra,0)),
 'storage',jsonb_build_object('used',used_bytes,'files',files,'quota',allowance.storage_bytes,'extra',coalesce(allowance.extra_bytes,0)));
end $$;
create function public.clinic_usage(business uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select private.clinic_usage(business)$$;
revoke all on function private.clinic_usage(uuid),public.clinic_usage(uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.clinic_usage(uuid),public.clinic_usage(uuid) to authenticated;
