create function public.prepare_clinic_reinvite(business uuid, recipient text, requested_role text, actor uuid, requested_name text)
returns boolean language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if public.can_resend_clinic_invite(business,recipient,requested_role,actor) then return true; end if;
 if requested_role not in ('admin','reception','employee') or length(trim(requested_name)) not between 1 and 160
    or not exists(select from public.business_members a where a.business_id=business and a.user_id=actor
      and a.active and a.role in ('owner','admin')) then return false; end if;

 select m.user_id into target from public.business_members m
 join auth.users u on u.id=m.user_id and lower(u.email)=lower(recipient) and u.email_confirmed_at is not null
 where m.business_id=business and not m.active and m.role<>'owner' and lower(m.email)=lower(recipient);
 if target is null then return false; end if;

 -- Keep one pending invitation, without changing the inactive membership or its grants.
 insert into private.clinic_invitations(business_id,user_id,display_name,email,role,invited_by)
 values(business,target,trim(requested_name),lower(recipient),requested_role,actor)
 on conflict (business_id,user_id) do update
 set display_name=excluded.display_name,role=excluded.role,invited_by=excluded.invited_by,
     expires_at=excluded.expires_at,id=excluded.id,email=excluded.email;
 if not exists(select from public.business_members where business_id=business and user_id=target and not active for update)
 then raise exception 'Membership already active'; end if;
 return true;
end $$;
revoke all on function public.prepare_clinic_reinvite(uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.prepare_clinic_reinvite(uuid,text,text,uuid,text) to service_role;

create or replace function private.clinic_invitation(accept_id uuid) returns jsonb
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
 values(inv.business_id,inv.user_id,inv.display_name,inv.email,inv.role)
 on conflict (business_id,user_id) do update
 set active=true,display_name=excluded.display_name,email=excluded.email,role=excluded.role
 where not business_members.active and business_members.role<>'owner'
 returning id into member;
 if member is null then return null; end if;
 delete from public.module_permissions where member_id=member;
 foreach module_name in array (case when inv.role='reception' then array['agenda','clients','clinical','time_clock'] when inv.role='employee' then array['agenda','clients','clinical','support','catalog','time_clock'] else array[]::text[] end) loop
  insert into public.module_permissions(business_id,member_id,module,allowed) values(inv.business_id,member,module_name,true);
 end loop;
 delete from private.clinic_invitations where id=inv.id;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(inv.business_id,auth.uid(),'member_invitation_accepted',member);
 return jsonb_build_object('accepted',true);
end $$;

create or replace function public.set_member_permissions(target_member uuid, target_role text, target_active boolean, grants jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare target public.business_members; actor_role text; entry record;
begin
  select * into target from public.business_members where id=target_member for update;
  actor_role := private.member_role(target.business_id);
  if actor_role is null or actor_role not in ('owner','admin') or target.role='owner' or target.user_id=auth.uid() then raise exception 'Permission denied'; end if;
  if target_role is null or target_role not in ('admin','reception','employee') or target_active is null or jsonb_typeof(grants) is distinct from 'object' then raise exception 'Invalid permissions'; end if;
  if not target.active and target_active then raise exception 'Invitation required'; end if;
  update public.business_members set role=target_role,active=target_active where id=target_member;
  delete from public.module_permissions where member_id=target_member;
  for entry in select key,value from jsonb_each(grants) loop
    if jsonb_typeof(entry.value) <> 'boolean' then raise exception 'Invalid permission value'; end if;
    insert into public.module_permissions(business_id,member_id,module,allowed) values(target.business_id,target_member,entry.key,entry.value='true'::jsonb);
  end loop;
  insert into public.audit_events(business_id,actor_id,action,record_id) values(target.business_id,auth.uid(),'permissions_changed',target_member);
end $$;
