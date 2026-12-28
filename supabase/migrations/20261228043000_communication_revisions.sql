create table public.communication_revisions (
 business_id uuid references public.businesses(id) on delete cascade,
 state_key text not null,
 module text not null,
 version integer not null,
 primary key (business_id,state_key)
);
alter table public.communication_revisions enable row level security;
revoke all on public.communication_revisions from public,anon,authenticated;
grant select on public.communication_revisions to authenticated;
create policy communication_read_revision on public.communication_revisions for select to authenticated
 using (private.module_allowed(business_id,module));
create function private.notify_communication_revision() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.communication_revisions(business_id,state_key,module,version)
 values(new.business_id,new.state_key,new.module,new.version)
 on conflict (business_id,state_key) do update set version=excluded.version,module=excluded.module;
 return new;
end $$;
revoke all on function private.notify_communication_revision() from public,anon,authenticated;
create trigger notify_communication_revision after insert or update on public.business_state
 for each row when (
   (new.module='support' and new.state_key in ('state:Atendimento:contacts','state:Atendimento:messages'))
   or (new.module='crm' and new.state_key in ('state:CRM:leads','state:CRM:stages'))
 )
 execute function private.notify_communication_revision();
alter publication supabase_realtime add table public.communication_revisions;
