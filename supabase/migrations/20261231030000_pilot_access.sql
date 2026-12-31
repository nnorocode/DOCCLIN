begin;

-- A Edge Function recebe o formulário. Apenas o servidor pode emitir o convite.
create table private.pilot_requests (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  person text not null, phone text not null, clinic text not null,
  city text not null, region text not null,
  created_at timestamptz not null default now(),
  token uuid unique, expires_at timestamptz,
  beneficiary uuid unique references auth.users(id) on delete set null,
  business_id uuid unique references public.businesses(id),
  activated_at timestamptz, free_extension_at timestamptz, onboarding jsonb
);
alter table private.pilot_requests enable row level security;
revoke all on private.pilot_requests from public,anon,authenticated,service_role;

create function public.request_pilot(person text,email text,phone text,clinic text,city text,region text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not coalesce(length(trim(person)) between 1 and 160 and length(trim(clinic)) between 1 and 160
    and length(trim(city)) between 1 and 120 and trim(region) ~ '^[a-zA-Z]{2}$'
    and length(phone)<=30 and length(regexp_replace(phone,'[^0-9]','','g')) between 10 and 13
    and length(email)<=254 and trim(email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$',false)
  then raise exception 'Confira os dados da solicitação.'; end if;
  insert into private.pilot_requests as p (person,email,phone,clinic,city,region)
    values(trim(person),lower(trim(email)),trim(phone),trim(clinic),trim(city),upper(trim(region)))
    on conflict on constraint pilot_requests_email_key do update set email=p.email
    returning id into result;
  return result;
end $$;

create function public.invite_pilot(request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  update private.pilot_requests set token=gen_random_uuid(),expires_at=now()+interval '7 days'
    where id=request_id and activated_at is null returning token into result;
  if not found then raise exception 'Convite indisponível.'; end if;
  return result;
end $$;

revoke all on function public.request_pilot(text,text,text,text,text,text),public.invite_pilot(uuid) from public,anon,authenticated;
grant execute on function public.request_pilot(text,text,text,text,text,text),public.invite_pilot(uuid) to service_role;

-- Só o que o e-mail do convite precisa, e só para o servidor.
create function public.pilot_message(invitation uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('email',email,'person',person,'clinic',clinic,'expires_at',expires_at)
  from private.pilot_requests where token=invitation and activated_at is null and expires_at>now()
$$;
revoke all on function public.pilot_message(uuid) from public,anon,authenticated;
grant execute on function public.pilot_message(uuid) to service_role;

create function public.accept_pilot(invitation uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  target private.pilot_requests;
  meta jsonb;
  business uuid;
begin
  if actor is null then raise exception 'Convite indisponível.'; end if;
  perform pg_advisory_xact_lock(hashtext(actor::text));
  select * into target from private.pilot_requests where token=invitation for update;
  if not found then raise exception 'Convite indisponível.'; end if;
  select raw_user_meta_data into meta from auth.users
    where id=actor and lower(trim(email))=target.email and email_confirmed_at is not null
      and deleted_at is null and (banned_until is null or banned_until<=now()) for share;
  if not found then raise exception 'Convite indisponível. Confirme o e-mail convidado.'; end if;
  if target.activated_at is not null and target.beneficiary=actor then return target.business_id; end if;
  if target.activated_at is not null or target.expires_at is null or target.expires_at<=now()
    or exists(select 1 from private.pilot_requests where beneficiary=actor)
  then raise exception 'Convite indisponível.'; end if;
  if not coalesce(length(trim(meta->>'business_name')) between 1 and 160
    and length(trim(meta->>'full_name')) between 1 and 160
    and jsonb_typeof(meta->'onboarding_profile')='object'
    and jsonb_typeof(meta->'onboarding_priorities')='array'
    and (meta->'onboarding_schedule' is null or jsonb_typeof(meta->'onboarding_schedule')='object'),false)
  then raise exception 'Conclua o cadastro da clínica.'; end if;

  -- Reaproveita a clínica que o login já criou, se ainda estiver pendente. Clínica aprovada ou bloqueada
  -- não muda. A concessão ocorre só aqui.
  business:=public.create_owned_business(meta->>'business_name',meta->>'full_name');
  update public.businesses set status='approved',plan='pro',trial_ends_at=now()+interval '2 months',
    details=details-'requested_plan'||jsonb_build_object(
      'city',coalesce(nullif(trim(details->>'city'),''),target.city),'state',coalesce(nullif(trim(details->>'state'),''),target.region))
    where id=business and status='pending';
  if not found then raise exception 'Convite indisponível.'; end if;
  update public.business_state s set value=(s.value::jsonb||jsonb_build_object('city',b.details->>'city','state',b.details->>'state'))::text
    from public.businesses b where b.id=business and s.business_id=business and s.state_key='gest-business-settings'
      and coalesce(trim(s.value::jsonb->>'city'),'')='';
  update private.pilot_requests set beneficiary=actor,business_id=business,activated_at=now(),
    onboarding=jsonb_build_object('profile',meta->'onboarding_profile','priorities',meta->'onboarding_priorities',
      'schedule',meta->'onboarding_schedule') where id=target.id;
  return business;
end $$;
revoke all on function public.accept_pilot(uuid) from public,anon;
grant execute on function public.accept_pilot(uuid) to authenticated;

-- Até a cobrança existir, liberar continuidade gratuita antes do bloqueio.
-- O fim original continua calculável a partir de activated_at.
create function private.extend_free_pilots() returns void
language sql security definer set search_path='' as $$
  with extended as (
    update public.businesses b set trial_ends_at=null
    from private.pilot_requests p where p.business_id=b.id and p.activated_at is not null
      and p.free_extension_at is null and b.status='approved' and b.plan='pro'
      and b.trial_ends_at<=now()+interval '1 hour'
    returning b.id
  )
  update private.pilot_requests set free_extension_at=now() where business_id in (select id from extended);
$$;
revoke all on function private.extend_free_pilots() from public,anon,authenticated;
select cron.schedule('docclin-pilot-continuity','*/15 * * * *','select private.extend_free_pilots()');
commit;
