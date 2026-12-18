begin;

create table public.clinic_whatsapp_custom_automations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  account_id text not null,
  template_name text not null,
  title text not null check (char_length(title) between 3 and 80),
  trigger_kind text not null check (trigger_kind in ('reservation','confirmation','appointmentConfirmed','aftercare','return','birthday','billingDue')),
  days integer not null check (days between 0 and 365),
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id,account_id,trigger_kind,days,template_name),
  foreign key (business_id,account_id,template_name)
    references public.clinic_whatsapp_templates(business_id,account_id,name) on delete cascade
);
alter table public.clinic_whatsapp_custom_automations enable row level security;
revoke all on public.clinic_whatsapp_custom_automations from public,anon,authenticated;
grant select,insert,update on public.clinic_whatsapp_custom_automations to service_role;

commit;
