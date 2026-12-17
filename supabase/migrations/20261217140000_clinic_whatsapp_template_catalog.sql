begin;

create table public.clinic_whatsapp_templates (
  business_id uuid not null references public.businesses(id) on delete cascade,
  account_id text not null check (account_id ~ '^[0-9]{5,30}$'),
  name text not null check (name ~ '^docclin_[a-z0-9_]{1,80}$'),
  title text not null check (char_length(title) between 3 and 80),
  body text not null check (char_length(body) between 1 and 1024),
  requested_category text not null check (requested_category in ('UTILITY', 'MARKETING')),
  provider_category text,
  status text not null default 'DRAFT',
  updated_at timestamptz not null default now(),
  primary key (business_id, account_id, name)
);

alter table public.clinic_whatsapp_templates enable row level security;
revoke all on public.clinic_whatsapp_templates from public, anon, authenticated;
grant select, insert, update on public.clinic_whatsapp_templates to service_role;

commit;
