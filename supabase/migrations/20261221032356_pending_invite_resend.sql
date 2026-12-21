-- A confirmed account may request another login link only for its existing invitation.
create function public.can_resend_clinic_invite(business uuid, recipient text, requested_role text, actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select from private.clinic_invitations i
  join auth.users u on u.id=i.user_id and lower(u.email)=i.email and u.email_confirmed_at is not null
  join public.business_members m on m.business_id=i.business_id and m.user_id=actor and m.active and m.role in ('owner','admin')
  join public.business_members a on a.business_id=i.business_id and a.user_id=i.invited_by and a.active and a.role in ('owner','admin')
  where i.business_id=business and i.email=lower(recipient) and i.role=requested_role
    and i.expires_at>now() and not exists(select from public.business_members b where b.business_id=i.business_id and b.user_id=i.user_id)
 )
$$;
revoke all on function public.can_resend_clinic_invite(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.can_resend_clinic_invite(uuid,text,text,uuid) to service_role;

create or replace function public.clinic_invitation(accept_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=private.clinic_invitation(accept_id);
 if result is not null and accept_id is null then
  result:=result || jsonb_build_object('hasPassword',exists(select from auth.users where id=auth.uid() and coalesce(encrypted_password,'')<>''));
 end if;
 return result;
end $$;
revoke all on function public.clinic_invitation(uuid) from public,anon;
grant execute on function public.clinic_invitation(uuid) to authenticated;
