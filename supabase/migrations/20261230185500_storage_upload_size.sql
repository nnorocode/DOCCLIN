-- Storage tests insert permissions before it has the final object size.
-- Keep the immediate quota check on sized writes. Reject unsized objects at commit.
do $patch$
declare definition text;
begin
  definition := pg_get_functiondef('private.guard_clinic_capacity()'::regprocedure);
  if strpos(definition,'if incoming is null and new.metadata is null then return new; end if;') = 0 then
    raise exception 'Unexpected capacity guard version';
  end if;
  execute replace(definition,
    'if incoming is null and new.metadata is null then return new; end if;',
    'if tg_op=''INSERT'' and incoming is null then return new; end if;');
end $patch$;

create function private.check_stored_file_size() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from storage.objects o where o.id=new.id
    and o.bucket_id in ('app-files','business-documents')
    and o.metadata->>'size' is null) then
    raise exception 'Tamanho do arquivo inválido.';
  end if;
  return null;
end $$;
revoke all on function private.check_stored_file_size() from public,anon,authenticated;
create constraint trigger require_final_file_size after insert on storage.objects
deferrable initially deferred for each row
when (new.bucket_id in ('app-files','business-documents') and new.metadata->>'size' is null)
execute function private.check_stored_file_size();
