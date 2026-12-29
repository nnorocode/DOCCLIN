create trigger notify_callback_task_revision after insert or update on public.business_state
 for each row when (new.module='tasks' and new.state_key='state:Tarefas:cards')
 execute function private.notify_communication_revision();

CREATE OR REPLACE FUNCTION public.doc_reception_alerts(b uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if not private.module_allowed(b,'tasks') or private.member_role(b) not in ('owner','admin','reception') then return '[]';end if;
 select jsonb_agg(jsonb_build_object('title',x->>'title','due',x->>'due','id',x->>'id')) into result
 from public.business_state s join public.doc_reception_config c using(business_id), lateral jsonb_array_elements(s.value::jsonb) x
 where s.business_id=b and s.state_key='state:Tarefas:cards' and x->>'source'='DOC IA'
 and x->>'stage' not in ('Concluída','Cancelada') and x->>'due'<=((now() at time zone (c.config->>'zone'))::date)::text;
 return coalesce(result,'[]');
end $function$;
