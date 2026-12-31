-- Resumo semanal: conta repetições da Agenda, compara com a semana anterior e soma o que está em atraso.
-- Continua sem nomes de pacientes.
begin;
create function private.week_appointments(biz uuid,first_day date) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_agg(total order by day) from (
  select d::date as day,(
   select count(*) from public.business_state s cross join lateral jsonb_array_elements(s.value::jsonb) v
   cross join lateral (select case when v->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (v->>'date')::date end as start) e
   where s.business_id=biz and s.state_key='gest-agenda-events' and coalesce(v->>'status','') not in ('canceled','cancelled')
   and e.start<=d::date and (e.start=d::date
    or v->>'repeat'='Diariamente'
    or v->>'repeat'='Semanalmente' and (d::date-e.start)%7=0
    or v->>'repeat'='Mensalmente' and extract(day from d)=least(extract(day from e.start),extract(day from date_trunc('month',d)+interval '1 month - 1 day')))
  ) as total from generate_series(first_day,first_day+6,interval '1 day') d
 ) days
$$;
revoke all on function private.week_appointments(uuid,date) from public,anon,authenticated;

create or replace function public.weekly_payload(biz uuid,person uuid,week date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target record; patients int[]; done int[]; days jsonb; ledger jsonb;
begin
 select * into target from private.weekly_eligible(now()) t join private.weekly_digest d on (t.b,t.u,t.week_start)=(d.business_id,d.user_id,d.monday)
 where t.b=biz and t.u=person and t.week_start=week and d.sent_at is null;
 if not found then return null; end if;
 select array[count(*) filter (where day between week-7 and week-1),count(*) filter (where day between week-14 and week-8)] into patients
 from (select case when v->>'createdAt' ~ '^\d{4}-\d{2}-\d{2}' then ((v->>'createdAt')::timestamptz at time zone target.zone)::date end as day
  from public.business_state s cross join lateral jsonb_array_elements(s.value::jsonb) v
  where s.business_id=biz and s.state_key='gest-clients') created;
 select array[count(*) filter (where day between week-7 and week-1),count(*) filter (where day between week-14 and week-8)] into done
 from (select (registered_at at time zone target.zone)::date as day from public.encounters where business_id=biz) attended;
 days:=private.week_appointments(biz,week);
 select coalesce(jsonb_agg(jsonb_build_object('kind',data->>'kind','grossCents',data->'grossCents','directCostCents',data->'directCostCents',
 'taxBps',data->'taxBps','feeBps',data->'feeBps','discountBps',data->'discountBps','installments',parts.items)),'[]'::jsonb) into ledger
 from public.financial_transactions f cross join lateral(
 select jsonb_agg(jsonb_build_object('amountCents',p->'amountCents','dueDate',p->>'dueDate','settledAt',p->>'settledAt','status',p->>'status')) items
 from jsonb_array_elements(f.data->'installments') p
 ) parts where business_id=biz and coalesce(data->>'cancelled','false')<>'true' and parts.items is not null
 and exists(select from jsonb_array_elements(parts.items) p where p->>'settledAt' between (week-14)::text and (week-1)::text
  or p->>'status' in ('pending','overdue') and p->>'dueDate'<=(week+6)::text);
 return jsonb_build_object('email',target.recipient,'clinic',target.clinic,'patients',patients[1],'done',done[1],
 'appointments',(select coalesce(sum(value::int),0) from jsonb_array_elements_text(days)),'days',days,
 'previous',jsonb_build_object('patients',patients[2],'done',done[2],'start',week-14,'end',week-8),
 'start',week-7,'end',week-1,'until',week+6,'ledger',ledger);
end $$;
revoke all on function public.weekly_payload(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.weekly_payload(uuid,uuid,date) to service_role;
commit;
