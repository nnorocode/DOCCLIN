create or replace function private.limit_panel(business uuid, action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare test boolean; phone_value text;
begin
 if not coalesce(private.assistant_manager(business),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 select coalesce(details->>'test_account','false')='true' into test from public.businesses where id=business and plan='pro';
 if not found then raise exception 'Disponível no Pro.'; end if;
 if action='subscribe' then
   phone_value:=regexp_replace(coalesce(payload->>'phone',''),'[^0-9]','','g');
   if test then phone_value:='5500000000000'; end if;
   if not test and (phone_value!~'^55[1-9][0-9]{9,10}$' or payload->>'consent' is distinct from 'true') then raise exception 'Informe o WhatsApp com +55 e autorize os avisos.'; end if;
   insert into private.limit_contacts values(business,phone_value,auth.uid(),now())
   on conflict(business_id) do update set phone=excluded.phone,actor=auth.uid(),consent_at=now();
 elsif action='unsubscribe' then
   delete from private.limit_contacts where business_id=business;
   update private.limit_alerts set status='cancelled' where business_id=business and status='pending';
 elsif action='check' and test then perform private.check_limits(business);
 elsif action is distinct from 'read' then raise exception 'Ação inválida.'; end if;
 return jsonb_build_object('test',test,'phone',(select phone from private.limit_contacts where business_id=business),
 'alerts',coalesce((select jsonb_agg(to_jsonb(a)) from
   (select resource,threshold,status,created_at from private.limit_alerts where business_id=business and status<>'cancelled' order by created_at desc limit 3) a),'[]'));
end $$;
