begin;

create table public.clinic_whatsapp_agenda_events (
  business_id uuid not null references public.businesses(id) on delete cascade,
  event_id text not null,
  rule text not null check (rule in ('reservation','appointmentConfirmed')),
  happened_at timestamptz not null default now(),
  primary key (business_id,event_id,rule)
);
alter table public.clinic_whatsapp_agenda_events enable row level security;
revoke all on public.clinic_whatsapp_agenda_events from public,anon,authenticated;

create function private.capture_clinic_whatsapp_agenda_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.clinic_whatsapp_agenda_events(business_id,event_id,rule)
  select new.business_id, entry->>'id',
    case when entry->>'status'='confirmed' then 'appointmentConfirmed' else 'reservation' end
  from jsonb_array_elements(coalesce(new.value::jsonb,'[]')) entry
  left join lateral (
    select old_entry from jsonb_array_elements(case when tg_op='UPDATE' then coalesce(old.value::jsonb,'[]') else '[]'::jsonb end) old_entry
    where old_entry->>'id'=entry->>'id' limit 1
  ) previous on true
  where entry->>'eventType'='consulta' and nullif(entry->>'patientId','') is not null
    and entry->>'id' ~ '^[0-9]+$'
    and ((previous.old_entry is null and coalesce(entry->>'status','pending')='pending')
      or (entry->>'status'='confirmed' and previous.old_entry->>'status' is distinct from 'confirmed'))
  on conflict do nothing;
  return new;
end $$;
revoke all on function private.capture_clinic_whatsapp_agenda_event() from public,anon,authenticated;
create trigger capture_clinic_whatsapp_agenda_event after insert or update of value on public.business_state
for each row when (new.state_key='gest-agenda-events') execute function private.capture_clinic_whatsapp_agenda_event();

create function public.clinic_whatsapp_automation_inputs(business uuid, first_day date, last_day date)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'patients', coalesce((select jsonb_agg(jsonb_build_object('id',p->'id','name',p->'name','phone',p->'phone','birthday',p->'birthday'))
      from public.business_state s cross join lateral jsonb_array_elements(s.value::jsonb) p
      where s.business_id=business and s.state_key='gest-clients'
        and p->'whatsappAutomationOptIn'='true'::jsonb and coalesce(p->>'status','') not in ('Inativo','inactive')),'[]'::jsonb),
    'agenda', coalesce((select jsonb_agg(jsonb_build_object('id',a.event_id,'rule',a.rule,'at',a.happened_at,
      'patientId',e->'patientId','date',e->'date','startMinutes',e->'startMinutes'))
      from public.clinic_whatsapp_agenda_events a join public.business_state s on s.business_id=a.business_id and s.state_key='gest-agenda-events'
      cross join lateral jsonb_array_elements(s.value::jsonb) e
      where a.business_id=business and a.happened_at >= first_day::timestamptz - interval '1 day'
        and e->>'id'=a.event_id and e->>'eventType'='consulta' and e->>'date' >= first_day::text
        and e->>'attendanceOutcome' is null
        and coalesce(e->>'status','pending')=case when a.rule='reservation' then 'pending' else 'confirmed' end),'[]'::jsonb),
    'visits', coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'patientId',e.patient_id,
      'at',e.registered_at,'date',e.data->'date','returnDate',e.data->'returnDate'))
      from public.encounters e where e.business_id=business and
        (e.registered_at >= first_day::timestamptz - interval '1 day' or e.data->>'returnDate' between first_day::text and last_day::text)),'[]'::jsonb),
    'billing', coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'part',p->>'id','patientId',e.patient_id,'date',p->>'dueDate'))
      from public.financial_transactions t join public.encounters e on e.business_id=t.business_id and e.id=t.encounter_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(t.data->'installments')='array' then t.data->'installments' else '[]'::jsonb end) p
      where t.business_id=business and t.data->>'kind'='income' and t.data->'cancelled' is distinct from 'true'::jsonb
        and p->>'status'='pending' and p->>'dueDate' between first_day::text and last_day::text
        and coalesce(p->>'amountCents','0') ~ '^[0-9]*[1-9][0-9]*$'),'[]'::jsonb)
  )
$$;
revoke all on function public.clinic_whatsapp_automation_inputs(uuid,date,date) from public,anon,authenticated;
grant execute on function public.clinic_whatsapp_automation_inputs(uuid,date,date) to service_role;

commit;
