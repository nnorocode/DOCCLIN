begin;

create unique index business_members_one_director on public.business_members (business_id) where role = 'owner';

create or replace function public.set_member_permissions(target_member uuid, target_role text, target_active boolean, grants jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare target public.business_members; actor_role text; entry record;
begin
  select * into target from public.business_members where id=target_member for update;
  actor_role := private.member_role(target.business_id);
  if actor_role is null or actor_role not in ('owner','admin') or target.role='owner' or target.user_id=auth.uid() then raise exception 'Permission denied'; end if;
  if target_role is null or target_role not in ('admin','reception','employee') or target_active is null or jsonb_typeof(grants) is distinct from 'object' then raise exception 'Invalid permissions'; end if;
  update public.business_members set role=target_role,active=target_active where id=target_member;
  delete from public.module_permissions where member_id=target_member;
  for entry in select key,value from jsonb_each(grants) loop
    if jsonb_typeof(entry.value) <> 'boolean' then raise exception 'Invalid permission value'; end if;
    insert into public.module_permissions(business_id,member_id,module,allowed) values(target.business_id,target_member,entry.key,entry.value='true'::jsonb);
  end loop;
  insert into public.audit_events(business_id,actor_id,action,record_id) values(target.business_id,auth.uid(),'permissions_changed',target_member);
end $$;

create or replace function public.register_invited_member(business uuid, invited_user uuid, invited_name text, invited_email text, invited_role text, inviting_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare member uuid; actor_role text; module_name text;
begin
  select role into actor_role from public.business_members where business_id=business and user_id=inviting_user and active for share;
  if actor_role is null or actor_role not in ('owner','admin') or invited_role not in ('admin','reception','employee') then raise exception 'Permission denied'; end if;
  insert into public.business_members(business_id,user_id,display_name,email,role) values(business,invited_user,invited_name,invited_email,invited_role) returning id into member;
  foreach module_name in array (case when invited_role='reception' then array['agenda','clients','clinical','time_clock'] when invited_role='employee' then array['agenda','clients','clinical','support','catalog','time_clock'] else array[]::text[] end) loop
    insert into public.module_permissions(business_id,member_id,module,allowed) values(business,member,module_name,true);
  end loop;
  insert into public.audit_events(business_id,actor_id,action,record_id) values(business,inviting_user,'member_invited',member);
end $$;

commit;
