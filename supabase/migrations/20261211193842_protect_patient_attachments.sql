begin;

-- Keep the saved keys and legacy URLs valid while requiring clinical access.
alter policy state_read on public.business_state using (
  private.module_allowed(business_id, module)
  and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin'))
  and (state_key not like 'gest-client-documents-%' or private.module_allowed(business_id, 'clinical'))
);

alter policy state_history_read on public.business_state_history using (
  private.module_allowed(business_id, module)
  and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin'))
  and (state_key not like 'gest-client-documents-%' or private.module_allowed(business_id, 'clinical'))
);

create function private.guard_patient_attachment_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.module_allowed(new.business_id, 'clinical') then
    raise exception 'Permissão de Prontuário necessária para alterar anexos.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_patient_attachment_write() from public, anon, authenticated;

create trigger guard_patient_attachment_write
before insert or update on public.business_state
for each row when (new.state_key like 'gest-client-documents-%')
execute function private.guard_patient_attachment_write();

create or replace function private.app_file_allowed(object_name text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(object_name, '/');
  business uuid;
  file_ref text := 'docclin-storage://app-files/' || object_name;
begin
  if array_length(parts,1) is distinct from 3 or parts[3] !~ '^[a-f0-9]{64}\.(pdf|png|jpg|webp)$' then
    return false;
  end if;
  begin
    business := parts[1]::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  if not private.module_allowed(business, parts[2])
    or (parts[2] in ('settings','team','reports','home','assistant') and private.member_role(business) not in ('owner','admin')) then
    return false;
  end if;

  -- Existing attachments share the clients folder with profile photos.
  if parts[2] = 'clients' and not private.module_allowed(business, 'clinical') then
    return not exists (
      select 1 from public.business_state s
      where s.business_id = business and s.state_key like 'gest-client-documents-%' and strpos(s.value, file_ref) > 0
    ) and not exists (
      select 1 from public.business_state_history h
      where h.business_id = business and h.state_key like 'gest-client-documents-%' and strpos(h.value, file_ref) > 0
    );
  end if;

  return true;
end;
$$;

commit;
