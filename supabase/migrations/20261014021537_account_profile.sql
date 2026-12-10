begin;
create function public.update_own_profile(business uuid, display_name text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=business and user_id=auth.uid() and active) then raise exception 'Permission denied'; end if;
 if length(trim(display_name)) not between 1 and 160 then raise exception 'Informe um nome válido.'; end if;
 update public.business_members m set display_name=trim(update_own_profile.display_name) where m.business_id=business and m.user_id=auth.uid();
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'own_profile_updated');
end $$;
revoke all on function public.update_own_profile(uuid,text) from public,anon;
grant execute on function public.update_own_profile(uuid,text) to authenticated;
create function private.sync_auth_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email is distinct from old.email then update public.business_members set email=new.email where user_id=new.id; end if;
 return new;
end $$;
create trigger sync_auth_email after update of email on auth.users for each row execute function private.sync_auth_email();
create function private.sync_business_profile() returns trigger language plpgsql security definer set search_path='' as $$
declare profile jsonb;
begin
 if new.state_key='gest-business-settings' and new.value is not null then
  profile:=new.value::jsonb;
  if coalesce(length(trim(profile->>'name')),0) not between 1 and 160 then raise exception 'Informe um nome válido para a empresa.'; end if;
  update public.businesses set name=trim(profile->>'name'),details=details||profile where id=new.business_id;
 end if;
 return new;
end $$;
create trigger sync_business_profile after insert or update on public.business_state for each row execute function private.sync_business_profile();
commit;
