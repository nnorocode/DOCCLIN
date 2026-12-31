-- Quem entra com Google, Microsoft ou Apple não tem senha no DOCCLIN e também pode aceitar o convite.
-- Muda só a exigência de senha: a função é a de 20261222040000_staff_access.sql.
CREATE OR REPLACE FUNCTION private.clinic_invitation(accept_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if not exists(select from auth.users where id=auth.uid() and coalesce(encrypted_password,'')<>'')
  and not exists(select from auth.identities where user_id=auth.uid() and provider in ('google','azure','apple')) then raise exception 'Defina sua senha'; end if;
 insert into public.business_members(business_id,user_id,display_name,email,role)
 values(inv.business_id,inv.user_id,inv.display_name,inv.email,inv.role)
 on conflict (business_id,user_id) do update
 set active=true,display_name=excluded.display_name,email=excluded.email,role=excluded.role
 where not business_members.active and business_members.role<>'owner'
 returning id into member;
 if member is null then return null; end if;
 delete from public.module_permissions where member_id=member;
 foreach module_name in array (case when inv.role='reception' then array['agenda','tasks','clients','crm','support','catalog','time_clock'] when inv.role='employee' then array['agenda','clients','clinical','support','catalog','time_clock'] else array[]::text[] end) loop
  insert into public.module_permissions(business_id,member_id,module,allowed) values(inv.business_id,member,module_name,true);
 end loop;
 delete from private.clinic_invitations where id=inv.id;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(inv.business_id,auth.uid(),'member_invitation_accepted',member);
 return jsonb_build_object('accepted',true);
end $function$;
