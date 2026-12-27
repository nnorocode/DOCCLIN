create or replace function public.doc_reception_snapshot(b uuid,p text) returns table(state_key text,value text,version bigint,last_visit timestamptz) language sql stable security definer set search_path='' as $$
 select s.state_key,s.value,s.version::bigint,(select max(e.registered_at) from public.encounters e where e.business_id=b and e.patient_id::text=t.state->>'clientId')
 from public.business_state s join public.doc_reception_threads t using(business_id) join public.doc_reception_config c using(business_id) join public.businesses org on org.id=s.business_id
 where s.business_id=b and t.phone=p and not t.human and c.config->>'active'='true' and org.plan='pro' and org.status='approved'
 and s.state_key in ('gest-business-settings','gest-priced-catalog','gest-catalog-records','gest-clients','gest-agenda-events','state:Atendimento:contacts','state:Atendimento:messages','state:CRM:leads','state:CRM:stages','state:Tarefas:cards','state:Tarefas:stages')
$$;
revoke all on function public.doc_reception_snapshot(uuid,text) from public,anon,authenticated;
grant execute on function public.doc_reception_snapshot(uuid,text) to service_role;
CREATE OR REPLACE FUNCTION public.clinic_whatsapp_virtual_welcome(business uuid, sender text, message_id text)
 RETURNS TABLE(recipient text, greeting text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.recipient,coalesce(nullif(btrim(c.config->>'greeting'),''),'Olá! Como podemos ajudar?')
  from public.clinic_whatsapp_messages m
  join public.business_state s on s.business_id=m.business_id and s.state_key='state:Atendimento:virtual-replies'
  left join public.doc_reception_config c on c.business_id=m.business_id
  where not exists(select from public.doc_reception_config c where c.business_id=business and c.config->>'active'='true') and m.business_id=business and m.phone_id=sender and m.provider_id=message_id and m.direction='inbound'
    and m.occurred_at>now()-interval '24 hours'
    and s.value::jsonb->'greeting'='true'::jsonb
    and not exists (
      select 1 from public.clinic_whatsapp_messages previous
      where previous.business_id=m.business_id and previous.phone_id=m.phone_id and previous.recipient=m.recipient
        and previous.direction='inbound' and previous.occurred_at>m.occurred_at-interval '24 hours'
        and (previous.occurred_at,previous.id)<(m.occurred_at,m.id)
    )
$function$
;
