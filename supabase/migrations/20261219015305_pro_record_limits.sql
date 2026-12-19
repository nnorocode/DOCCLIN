create or replace function private.clinic_usage(business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg public.assistant_config; allowance private.clinic_allowances; tier text; zone text;
 localday date; firstday date; cycle timestamptz; renew timestamptz;
 questions int; today_count int; ai_limit int; day_limit int; wa_used numeric; wa_limit numeric;
 user_count int; client_count int; item_count int; caps int[]; file_bytes bigint;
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
 caps:=case tier when 'standard' then array[2,500,500] when 'plus' then array[5,2000,2000]
   when 'pro' then array[10,5000,2000] else array[null,null,null]::integer[] end;
 if tier='pro' then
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
   || case when tier='pro' then jsonb_build_array(
     jsonb_build_object('label','Arquivos','used',file_bytes,'quota',5000000000,'unit','bytes'))
   else '[]'::jsonb end);
end $$;
