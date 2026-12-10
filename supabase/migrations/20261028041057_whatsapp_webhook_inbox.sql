-- Staging inbox only. No browser access and no automatic tenant assignment.
create table public.whatsapp_webhook_inbox (
  payload_hash text primary key check (payload_hash ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload->>'object' = 'whatsapp_business_account')
);
create index whatsapp_webhook_inbox_received_at_idx on public.whatsapp_webhook_inbox(received_at);
alter table public.whatsapp_webhook_inbox enable row level security;
revoke all on public.whatsapp_webhook_inbox from public, anon, authenticated;
grant select, insert, delete on public.whatsapp_webhook_inbox to service_role;
comment on table public.whatsapp_webhook_inbox is 'Signed Meta webhook staging; service-only. Tenant routing and UI processing not activated.';
