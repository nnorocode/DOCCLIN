create table private.clock_tutorial_views (
  user_id uuid primary key references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now()
);
alter table private.clock_tutorial_views enable row level security;
revoke all on private.clock_tutorial_views from public, anon, authenticated;

create function public.claim_clock_tutorial() returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then return false; end if;
  insert into private.clock_tutorial_views(user_id) values (auth.uid())
  on conflict (user_id) do nothing;
  return found;
end;
$$;
revoke all on function public.claim_clock_tutorial() from public, anon;
grant execute on function public.claim_clock_tutorial() to authenticated;
