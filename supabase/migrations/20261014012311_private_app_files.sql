begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('app-files','app-files',false,10485760,array['application/pdf','image/png','image/jpeg','image/webp']);
create function private.app_file_allowed(object_name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(object_name,'/'); business uuid;
begin
 if array_length(parts,1)<>3 or parts[3] !~ '^[a-f0-9]{64}\.(pdf|png|jpg|webp)$' then return false; end if;
 begin business:=parts[1]::uuid; exception when invalid_text_representation then return false; end;
 return private.module_allowed(business,parts[2]) and (parts[2] not in ('settings','team','reports','home','assistant') or private.member_role(business) in ('owner','admin'));
end $$;
revoke all on function private.app_file_allowed(text) from public;
grant execute on function private.app_file_allowed(text) to authenticated;
create policy app_files_read on storage.objects for select to authenticated using(bucket_id='app-files' and private.app_file_allowed(name));
create policy app_files_create on storage.objects for insert to authenticated with check(bucket_id='app-files' and private.app_file_allowed(name));
commit;
