create table public.agenda_revisions (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 version integer not null
);
alter table public.agenda_revisions enable row level security;
revoke all on public.agenda_revisions from public,anon,authenticated;
grant select on public.agenda_revisions to authenticated;
create policy agenda_read_revision on public.agenda_revisions for select to authenticated
 using (private.module_allowed(business_id,'agenda'));
create function private.notify_agenda_revision() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.agenda_revisions(business_id,version) values(new.business_id,new.version)
 on conflict (business_id) do update set version=excluded.version;
 return new;
end $$;
revoke all on function private.notify_agenda_revision() from public,anon,authenticated;
create trigger notify_agenda_revision after insert or update on public.business_state
 for each row when (new.state_key='gest-agenda-events' and new.module='agenda')
 execute function private.notify_agenda_revision();
alter publication supabase_realtime add table public.agenda_revisions;
