CREATE OR REPLACE FUNCTION private.seasonal_inputs(business uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'campaigns',coalesce((select value::jsonb from public.business_state
      where business_id=business and state_key='gest-automatic-campaigns'),'[]'::jsonb),
    'patients',coalesce((select jsonb_agg(jsonb_build_object('id',p->'id','name',p->'name','phone',p->'phone',
      'birthday',p->'birthday','status',p->'status','whatsappCampaignOptIn',true))
      from public.business_state b cross join lateral jsonb_array_elements(b.value::jsonb) p
      where b.business_id=business and b.state_key='gest-clients' and p->>'status'='Ativo'
      and p->'whatsappCampaignOptIn'='true'::jsonb),'[]'::jsonb))
$function$
;
