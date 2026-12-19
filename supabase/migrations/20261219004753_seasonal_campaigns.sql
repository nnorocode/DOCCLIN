create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create function private.seasonal_inputs(business uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'campaigns',coalesce((select value::jsonb from public.business_state
      where business_id=business and state_key='gest-automatic-campaigns'),'[]'::jsonb),
    'patients',coalesce((select jsonb_agg(jsonb_build_object('name',p->'name','phone',p->'phone',
      'birthday',p->'birthday','status',p->'status','whatsappCampaignOptIn',true))
      from public.business_state b cross join lateral jsonb_array_elements(b.value::jsonb) p
      where b.business_id=business and b.state_key='gest-clients' and p->>'status'='Ativo'
      and p->'whatsappCampaignOptIn'='true'::jsonb),'[]'::jsonb))
$$;
create function public.clinic_seasonal_inputs(business uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select private.seasonal_inputs(business) $$;

select vault.create_secret(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'docclin_seasonal_worker');
create function private.seasonal_authorized(credential text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from vault.decrypted_secrets where name='docclin_seasonal_worker' and decrypted_secret=credential)
$$;
create function public.clinic_seasonal_authorized(credential text) returns boolean
language sql stable security invoker set search_path='' as $$ select private.seasonal_authorized(credential) $$;

revoke all on function private.seasonal_inputs(uuid), private.seasonal_authorized(text),
  public.clinic_seasonal_inputs(uuid), public.clinic_seasonal_authorized(text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.seasonal_inputs(uuid), private.seasonal_authorized(text),
  public.clinic_seasonal_inputs(uuid), public.clinic_seasonal_authorized(text) to service_role;

create unique index clinic_seasonal_once on public.clinic_whatsapp_messages(business_id,request_key)
  where request_key like 'seasonal:%' or request_key like 'simulation:seasonal:%';

-- Configure the Edge Function URL in Vault for each environment.
select cron.schedule('docclin-seasonal','*/5 * * * *',$job$
  select net.http_post(url:=endpoint.decrypted_secret,
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker.decrypted_secret),
    body:='{"action":"run-seasonal"}'::jsonb,timeout_milliseconds:=55000)
  from vault.decrypted_secrets worker, vault.decrypted_secrets endpoint
  where worker.name='docclin_seasonal_worker' and endpoint.name='docclin_seasonal_url'
    and endpoint.decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/clinic-whatsapp$';
$job$);
