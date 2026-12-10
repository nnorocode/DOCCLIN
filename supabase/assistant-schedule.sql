-- Optional installation AFTER credentials/Edge tests. Never run automatically.
-- Store the function URL and a >=32-character random worker secret in Vault
-- under these names. Never put OPENAI_API_KEY or service_role in this script.
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create or replace function private.invoke_assistant_worker() returns void
language plpgsql security definer set search_path='' as $$
declare endpoint text; token text;
begin
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='docclin_assistant_worker_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='docclin_assistant_worker_secret';
 if endpoint is null or token is null or length(token)<32 or endpoint !~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/assistant-worker$' then return; end if;
 perform net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','x-assistant-secret',token),body:='{}'::jsonb,timeout_milliseconds:=80000);
end $$;
revoke all on function private.invoke_assistant_worker() from public,anon,authenticated;
select cron.schedule('docclin-assistant-daily','* * * * *','select private.invoke_assistant_worker();');
select cron.alter_job(job_id:=jobid,active:=false) from cron.job where jobname='docclin-assistant-daily';
commit;
-- Activation is a separate, deliberate operation after tests:
-- select cron.alter_job(job_id:=jobid,active:=true) from cron.job where jobname='docclin-assistant-daily';
