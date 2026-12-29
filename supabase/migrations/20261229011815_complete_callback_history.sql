-- Task, support record and CRM history commit together under the business write lock.
create function private.complete_reception_callback() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  completed text[];
  contacts jsonb;
  resolved jsonb;
  events jsonb;
  actor text;
  finished timestamptz := statement_timestamp();
begin
  if jsonb_typeof(old.value::jsonb) is distinct from 'array'
     or jsonb_typeof(new.value::jsonb) is distinct from 'array' then return new; end if;

  select array_agg(prev->>'id') into completed
  from jsonb_array_elements(old.value::jsonb) prev
  join jsonb_array_elements(new.value::jsonb) curr on curr->>'id'=prev->>'id'
  where prev->>'source'='DOC IA' and prev->>'stage' not in ('Cancelada','Concluída')
    and curr->>'stage'='Concluída' and nullif(prev->>'id','') is not null;
  if completed is null then return new; end if;

  select value::jsonb into contacts from public.business_state
    where business_id=new.business_id and state_key='state:Atendimento:contacts' for update;
  if jsonb_typeof(contacts) is distinct from 'array' then return new; end if;

  select display_name into actor from public.business_members
    where business_id=new.business_id and user_id=auth.uid() and active;

  -- Ignore superseded conversations, including earlier dates of the same task.
  with linked as (
    select item, pos, item->>'callbackTask'=any(completed)
      and item->>'stage'='Retorno agendado' as matched
    from jsonb_array_elements(contacts) with ordinality as c(item,pos)
  )
  select jsonb_agg(case when matched then item || jsonb_build_object(
      'stage','Resolvidos','returnDate','','updated',finished,
      'callbackCompletedAt',finished,'callbackCompletedBy',auth.uid())
    else item end order by pos),
    jsonb_object_agg('callback:'||(item->>'callbackTask'),jsonb_build_object(
      'name',item->>'person','status','Retorno concluído','date','',
      'message','Tarefa de retorno concluída por '||coalesce(nullif(actor,''),'Equipe')||
        ' · Atendimento nº '||coalesce(item->>'number','—'),
      'completedAt',finished,'completedBy',auth.uid(),'clientId',item->>'clientId',
      'callbackTask',item->>'callbackTask','conversation',item->>'number'))
      filter(where matched)
    into resolved,events from linked;
  if events is null then return new; end if;

  update public.business_state set value=resolved::text
    where business_id=new.business_id and state_key='state:Atendimento:contacts';

  -- Preserve manual follow-ups and the first completion of each task.
  update public.business_state set value=(events || coalesce(value::jsonb,'{}'::jsonb))::text
    where business_id=new.business_id and state_key='gest-contact-journeys';
  if not found then
    insert into public.business_state(business_id,state_key,module,value)
      values(new.business_id,'gest-contact-journeys','crm',events::text);
  end if;
  return new;
end $$;
revoke all on function private.complete_reception_callback() from public,anon,authenticated;

create trigger complete_reception_callback after update of value on public.business_state
 for each row when (new.module='tasks' and new.state_key='state:Tarefas:cards')
 execute function private.complete_reception_callback();

create trigger notify_contact_journey_revision after insert or update on public.business_state
 for each row when (new.module='crm' and new.state_key='gest-contact-journeys')
 execute function private.notify_communication_revision();
