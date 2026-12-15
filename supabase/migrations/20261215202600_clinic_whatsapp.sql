begin;

create table public.clinic_whatsapp_connections (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  account_id text not null check (account_id ~ '^[0-9]{5,30}$'),
  phone_id text not null unique check (phone_id ~ '^[0-9]{5,30}$'),
  display_phone text not null,
  token_encrypted text not null,
  dry_run boolean not null default true,
  reminder_template text check (reminder_template ~ '^clinica_lembrete_consulta_[a-f0-9]{16}$'),
  connected_at timestamptz not null default now(),
  unique (business_id, phone_id)
);

create table public.clinic_whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  phone_id text not null,
  recipient text not null check (recipient ~ '^[0-9]{7,18}$'),
  contact_name text not null default '',
  direction text not null check (direction in ('inbound','outbound')),
  body text not null check (char_length(body) between 1 and 4096),
  status text not null check (status in ('received','processing','accepted','sent','delivered','read','failed','simulated')),
  provider_id text,
  request_key text,
  occurred_at timestamptz not null default now(),
  unique(phone_id, provider_id),
  unique(business_id, phone_id, request_key)
);
create index clinic_whatsapp_threads on public.clinic_whatsapp_messages(business_id,phone_id,occurred_at desc);
create index clinic_whatsapp_recipient on public.clinic_whatsapp_messages(business_id,phone_id,recipient,occurred_at desc);

alter table public.clinic_whatsapp_connections enable row level security;
alter table public.clinic_whatsapp_messages enable row level security;
revoke all on public.clinic_whatsapp_connections,public.clinic_whatsapp_messages from public,anon,authenticated;
grant select,insert,update,delete on public.clinic_whatsapp_connections to service_role;
grant select,insert,update on public.clinic_whatsapp_messages to service_role;

-- Keep staging and routing in one transaction. Retries can replay without duplicating history.
create function public.route_clinic_whatsapp_webhook(digest text, event jsonb) returns void
language plpgsql set search_path='' as $$
declare entry jsonb; change jsonb; data jsonb; item jsonb; link record; number text; happened timestamptz;
begin
  insert into public.whatsapp_webhook_inbox(payload_hash,payload) values(digest,event) on conflict do nothing;
  for entry in select value from jsonb_array_elements(event->'entry') loop
    for change in select value from jsonb_array_elements(case when jsonb_typeof(entry->'changes')='array' then entry->'changes' else '[]'::jsonb end) loop
      if change->>'field' is distinct from 'messages' then continue; end if;
      data:=change->'value';
      select business_id,phone_id into link from public.clinic_whatsapp_connections
        where account_id=entry->>'id' and phone_id=data#>>'{metadata,phone_number_id}' for share;
      if not found then continue; end if;
      for item in select value from jsonb_array_elements(case when jsonb_typeof(data->'messages')='array' then data->'messages' else '[]'::jsonb end) loop
        number:=item->>'from';
        if coalesce(number,'') !~ '^[0-9]{7,18}$' or length(coalesce(item->>'id','')) not between 1 and 512 then continue; end if;
        happened:=case when coalesce(item->>'timestamp','') ~ '^[0-9]{1,10}$' then pg_catalog.to_timestamp((item->>'timestamp')::double precision) else now() end;
        insert into public.clinic_whatsapp_messages(business_id,phone_id,recipient,contact_name,direction,body,status,provider_id,occurred_at)
        values(link.business_id,link.phone_id,number,left(coalesce((
          select contact#>>'{profile,name}' from jsonb_array_elements(case when jsonb_typeof(data->'contacts')='array' then data->'contacts' else '[]'::jsonb end) contact
          where contact->>'wa_id'=number limit 1
        ),''),160),'inbound',left(coalesce(nullif(item#>>'{text,body}',''),'[Mensagem sem texto]'),4096),'received',item->>'id',least(happened,now()))
        on conflict(phone_id,provider_id) do nothing;
      end loop;
      for item in select value from jsonb_array_elements(case when jsonb_typeof(data->'statuses')='array' then data->'statuses' else '[]'::jsonb end) loop
        if coalesce(item->>'status','') not in ('sent','delivered','read','failed') then continue; end if;
        update public.clinic_whatsapp_messages set status=item->>'status'
        where business_id=link.business_id and phone_id=link.phone_id and provider_id=item->>'id' and direction='outbound'
          and (status in ('accepted','sent') or (status='delivered' and item->>'status'='read'));
      end loop;
    end loop;
  end loop;
end;
$$;
revoke all on function public.route_clinic_whatsapp_webhook(text,jsonb) from public,anon,authenticated;
grant execute on function public.route_clinic_whatsapp_webhook(text,jsonb) to service_role;

create function public.clinic_whatsapp_threads(business uuid, sender text)
returns table(recipient text, contact_name text, body text, occurred_at timestamptz)
language sql stable set search_path='' as $$
  select m.recipient,m.contact_name,m.body,m.occurred_at from (
    select distinct on (w.recipient) w.recipient,
      coalesce(nullif(w.contact_name,''), (select r.contact_name from public.clinic_whatsapp_messages r
        where r.business_id=business and r.phone_id=sender and r.recipient=w.recipient and r.contact_name<>''
        order by r.occurred_at desc limit 1),'') as contact_name,
      w.body,w.occurred_at
    from public.clinic_whatsapp_messages w where w.business_id=business and w.phone_id=sender
    order by w.recipient,w.occurred_at desc,w.id
  ) m order by m.occurred_at desc limit 100
$$;
revoke all on function public.clinic_whatsapp_threads(uuid,text) from public,anon,authenticated;
grant execute on function public.clinic_whatsapp_threads(uuid,text) to service_role;

create function public.clinic_whatsapp_reminder_inputs(business uuid)
returns table(state_key text,value text)
language sql stable security definer set search_path='' as $$
  select s.state_key,case
    when s.state_key='gest-clients' then coalesce((select jsonb_agg(jsonb_build_object(
      'id',p->'id','name',p->'name','phone',p->'phone','whatsappReminderOptIn',true))
      from jsonb_array_elements(s.value::jsonb) p where p->'whatsappReminderOptIn'='true'::jsonb),'[]'::jsonb)::text
    when s.state_key='gest-agenda-events' then coalesce((select jsonb_agg(jsonb_build_object(
      'id',e->'id','date',e->'date','startMinutes',e->'startMinutes','patientId',e->'patientId',
      'eventType',e->'eventType','status',e->'status','attendanceOutcome',e->'attendanceOutcome'))
      from jsonb_array_elements(s.value::jsonb) e where e->>'eventType'='consulta'),'[]'::jsonb)::text
    else s.value end
  from public.business_state s
  where s.business_id=business and s.value is not null
    and s.state_key in ('gest-agenda-events','gest-clients','state:Atendimento:message-automation-settings')
$$;
revoke all on function public.clinic_whatsapp_reminder_inputs(uuid) from public,anon,authenticated;
grant execute on function public.clinic_whatsapp_reminder_inputs(uuid) to service_role;

commit;
