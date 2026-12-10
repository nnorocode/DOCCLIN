begin;
create or replace function private.validate_signed_documents() returns trigger language plpgsql security definer set search_path='' as $$
declare document jsonb; path text;
begin
 for document in select * from jsonb_array_elements(coalesce(new.data->'documents','[]')) loop
  if document->>'status'='Assinado' then
   path:=replace(document->>'signedFile','docclin-storage://app-files/','');
   if path is null or path not like new.business_id::text||'/clinical/%.pdf' or not exists(select 1 from storage.objects where bucket_id='app-files' and name=path) then raise exception 'Anexe o PDF assinado antes de registrar a assinatura.'; end if;
   perform (document->>'signedAt')::date;
  end if;
 end loop;
 return new;
end $$;
drop trigger if exists validate_signed_documents on public.clinical_records;
create trigger validate_signed_documents before insert or update on public.clinical_records for each row execute function private.validate_signed_documents();
commit;
