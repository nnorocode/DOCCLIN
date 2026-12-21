-- Existing members_read RLS permits users to see their own inactive row.
do $$
begin
  if exists (select from pg_publication where pubname='supabase_realtime')
    and not exists (select from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='business_members') then
    alter publication supabase_realtime add table public.business_members;
  end if;
end $$;
