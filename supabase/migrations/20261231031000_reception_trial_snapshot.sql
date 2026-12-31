-- Não preparar contexto da DOC IA após o fim efetivo do acesso.
create or replace function public.doc_reception_snapshot(b uuid,p text) returns table(state_key text,value text,version bigint,last_visit timestamptz) language sql stable security definer set search_path='' as $$
 select s.state_key,s.value,s.version::bigint,(select max(e.registered_at) from public.encounters e where e.business_id=b and e.patient_id::text=t.state->>'clientId')
 from public.business_state s join public.doc_reception_threads t using(business_id) join public.doc_reception_config c using(business_id) join public.businesses org on org.id=s.business_id
 where s.business_id=b and t.phone=p and not t.human and c.config->>'active'='true' and org.plan='pro' and org.status='approved' and (org.trial_ends_at is null or org.trial_ends_at>now())
 and s.state_key in ('gest-business-settings','gest-priced-catalog','gest-catalog-records','gest-clients','gest-agenda-events','state:Atendimento:contacts','state:Atendimento:messages','state:CRM:leads','state:CRM:stages','state:Tarefas:cards','state:Tarefas:stages')
$$;
revoke all on function public.doc_reception_snapshot(uuid,text) from public,anon,authenticated;
grant execute on function public.doc_reception_snapshot(uuid,text) to service_role;
