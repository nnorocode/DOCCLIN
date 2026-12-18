create function public.clinic_whatsapp_virtual_welcome(business uuid, sender text, message_id text)
returns table(recipient text, greeting text)
language sql stable security definer set search_path='' as $$
  select m.recipient,coalesce(nullif(btrim(t.value::jsonb #>> '{0,1}'),''),'Olá! Como podemos ajudar?')
  from public.clinic_whatsapp_messages m
  join public.business_state s on s.business_id=m.business_id and s.state_key='state:Atendimento:virtual-replies'
  left join public.business_state t on t.business_id=m.business_id and t.state_key='state:Atendimento:templates'
  where m.business_id=business and m.phone_id=sender and m.provider_id=message_id and m.direction='inbound'
    and m.occurred_at>now()-interval '24 hours'
    and s.value::jsonb->'greeting'='true'::jsonb
    and not exists (
      select 1 from public.clinic_whatsapp_messages previous
      where previous.business_id=m.business_id and previous.phone_id=m.phone_id and previous.recipient=m.recipient
        and previous.direction='inbound' and previous.occurred_at>m.occurred_at-interval '24 hours'
        and (previous.occurred_at,previous.id)<(m.occurred_at,m.id)
    )
$$;
revoke all on function public.clinic_whatsapp_virtual_welcome(uuid,text,text) from public,anon,authenticated;
grant execute on function public.clinic_whatsapp_virtual_welcome(uuid,text,text) to service_role;
