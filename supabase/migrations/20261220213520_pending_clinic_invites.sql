create table private.clinic_invitations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses on delete cascade,
 user_id uuid not null references auth.users on delete cascade,
 invited_by uuid not null references auth.users on delete cascade,
 display_name text not null, email text not null,
 role text not null check(role in ('admin','employee','reception')),
 expires_at timestamptz not null default now()+ interval '7 days',
 unique(business_id,user_id)
);
alter table private.clinic_invitations enable row level security;
revoke all on private.clinic_invitations from public,anon,authenticated;
create index clinic_invitation_target on private.clinic_invitations(user_id);
create index clinic_invitation_actor on private.clinic_invitations(invited_by);

create or replace function public.register_invited_member(business uuid, invited_user uuid, invited_name text, invited_email text, invited_role text, inviting_user uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.business_members where business_id=business and user_id=inviting_user and active and role in ('owner','admin'))
 or not exists(select from auth.users where id=invited_user and lower(email)=lower(invited_email) and invited_at is not null)
 or exists(select from public.business_members where business_id=business and user_id=invited_user)
 then raise exception 'Convite inválido'; end if;
 insert into private.clinic_invitations(business_id,user_id,display_name,email,role,invited_by)
 values(business,invited_user,invited_name,lower(invited_email),invited_role,inviting_user)
 on conflict (business_id,user_id) do update set display_name=excluded.display_name,email=excluded.email,role=excluded.role,invited_by=excluded.invited_by,expires_at=excluded.expires_at,id=excluded.id;
end $$;
revoke all on function public.register_invited_member(uuid,uuid,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.register_invited_member(uuid,uuid,text,text,text,uuid) to service_role;

create function private.clinic_invitation(accept_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv private.clinic_invitations; member uuid; module_name text; clinic text;
begin
 if auth.uid() is null then raise exception 'Acesso negado'; end if;
 select i.* into inv from private.clinic_invitations i
 join auth.users u on u.id=i.user_id and lower(u.email)=i.email and u.email_confirmed_at is not null
 join public.business_members a on a.business_id=i.business_id and a.user_id=i.invited_by and a.active and a.role in ('owner','admin')
 where i.user_id=auth.uid() and i.expires_at>now() and (accept_id is null or i.id=accept_id)
 order by i.expires_at desc limit 1 for update of i;
 if not found then return null; end if;
 select name into clinic from public.businesses where id=inv.business_id and status='approved';
 if not found then return null; end if;
 if accept_id is null then return jsonb_build_object('id',inv.id,'clinic',clinic,'role',inv.role); end if;
 if not exists(select from auth.users where id=auth.uid() and coalesce(encrypted_password,'')<>'') then raise exception 'Defina sua senha'; end if;
 insert into public.business_members(business_id,user_id,display_name,email,role)
 values(inv.business_id,inv.user_id,inv.display_name,inv.email,inv.role) returning id into member;
 foreach module_name in array (case when inv.role='reception' then array['agenda','clients','clinical','time_clock'] when inv.role='employee' then array['agenda','clients','clinical','support','catalog','time_clock'] else array[]::text[] end) loop
  insert into public.module_permissions(business_id,member_id,module,allowed) values(inv.business_id,member,module_name,true);
 end loop;
 delete from private.clinic_invitations where id=inv.id;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(inv.business_id,auth.uid(),'member_invitation_accepted',member);
 return jsonb_build_object('accepted',true);
end $$;
create function public.clinic_invitation(accept_id uuid default null) returns jsonb
language sql security invoker set search_path='' as $$select private.clinic_invitation(accept_id)$$;
revoke all on function public.clinic_invitation(uuid),private.clinic_invitation(uuid) from public,anon;
grant execute on function public.clinic_invitation(uuid),private.clinic_invitation(uuid) to authenticated;
