begin;
alter table public.businesses add column details jsonb not null default '{}'::jsonb;
alter table public.businesses add column status text not null default 'pending' check(status in ('pending','approved','suspended'));
alter table public.businesses add column plan text not null default 'pro' check(plan in ('standard','plus','pro','consultoria'));
alter table public.businesses add column trial_ends_at timestamptz;
alter table public.business_members add column phone text not null default '';

create or replace function private.module_allowed(business uuid, requested_module text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.business_members m join public.businesses b on b.id=m.business_id
 where m.business_id=business and m.user_id=auth.uid() and m.active and b.status='approved'
 and (b.trial_ends_at is null or b.trial_ends_at>now())
 and (m.role in ('owner','admin') or exists(select 1 from public.module_permissions p where p.member_id=m.id and p.business_id=business and p.module=requested_module and p.allowed)))
$$;
create or replace function public.create_owned_business(business_name text, owner_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare business uuid; actor uuid:=auth.uid(); metadata jsonb; contact_email text; details jsonb;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 perform pg_advisory_xact_lock(hashtext(actor::text));
 select business_id into business from public.business_members where user_id=actor and role='owner' limit 1;
 if business is not null then return business; end if;
 select raw_user_meta_data,email into metadata,contact_email from auth.users where id=actor;
 details:=jsonb_build_object('business_type',coalesce(metadata->>'business_type','Clínica'),
  'document',coalesce(metadata->>'document',''),'phone',coalesce(metadata->>'company_phone',''),
  'email',coalesce(metadata->>'company_email',''),'city',coalesce(metadata->>'city',''),'state',coalesce(metadata->>'state',''),
  'requested_plan',coalesce(metadata->>'requested_plan','pro'));
 insert into public.businesses(name,details) values(trim(business_name),details) returning id into business;
 insert into public.business_members(business_id,user_id,display_name,email,phone,role)
 values(business,actor,left(trim(owner_name),160),contact_email,coalesce(metadata->>'phone',''),'owner');
 insert into public.business_state(business_id,state_key,module,value)
 values(business,'gest-business-settings','settings',jsonb_build_object('name',trim(business_name),'email',details->>'email',
 'document',details->>'document','phone',details->>'phone','city',details->>'city','state',details->>'state',
 'address','','neighborhood','','cep','')::text);
 return business;
end $$;
revoke all on function public.create_owned_business(text,text) from public,anon;
grant execute on function public.create_owned_business(text,text) to authenticated;

-- Time-clock configuration is still administered through the existing manager UI.
-- Individual clock writes will use their own server-validated endpoint, not this snapshot.
alter policy state_read on public.business_state using(private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin')));
alter policy state_create on public.business_state with check(updated_by=(select auth.uid()) and private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin')));
alter policy state_update on public.business_state using(private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin')))
 with check(updated_by=(select auth.uid()) and private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin')));
commit;
