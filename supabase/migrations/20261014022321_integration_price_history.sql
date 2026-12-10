begin;
create table public.marketplace_quotes (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id),
 product_id text not null, source text not null check(source in ('amazon','shopee','magalu','mercado_livre')),
 title text not null, price_cents bigint not null check(price_cents>0), shipping_cents bigint check(shipping_cents>=0),
 product_url text not null check(product_url ~ '^https://'), collected_at timestamptz not null default now(),
 external_id text not null, available boolean not null default true,
 unique(business_id,product_id,source,external_id,collected_at)
);
create index marketplace_quotes_history_idx on public.marketplace_quotes(business_id,product_id,collected_at desc);
alter table public.marketplace_quotes enable row level security;
revoke all on public.marketplace_quotes from public,anon,authenticated;
grant select on public.marketplace_quotes to authenticated;
grant select,insert on public.marketplace_quotes to service_role;
create policy marketplace_quotes_read on public.marketplace_quotes for select to authenticated using(private.module_allowed(business_id,'purchases'));
commit;
