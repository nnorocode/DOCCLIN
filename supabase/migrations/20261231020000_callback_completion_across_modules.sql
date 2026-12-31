-- Concluir a tarefa de retorno também encerra a conversa e registra o histórico no CRM.
-- Quem tem Tarefas não precisa de acesso direto a Mensagens e CRM para isso.
-- Depende de 20261231010000: guard_member_write é a mesma função, com o fluxo 'callback'.
create or replace function private.guard_member_write() returns trigger language plpgsql security definer set search_path='' as $$
declare b uuid; flow text; area text; prev jsonb; nxt jsonb; c boolean; e boolean; d boolean; requires_create boolean; requires_edit boolean; requires_delete boolean;
begin
 if auth.uid() is null then return new; end if;
 b:=new.business_id;
 if private.member_role(b) in ('admin','owner') then return new; end if;
 flow:=current_setting('docclin.workflow',true);
 if flow='clinical' and tg_table_name='business_state' then
  if new.state_key in ('gest-agenda-events','gest-stock-records','state:Tarefas:cards') then return new; end if;
 end if;
 if flow='callback' and tg_table_name='business_state' then
  if new.state_key in ('state:Atendimento:contacts','gest-contact-journeys') then return new; end if;
 end if;
 if flow='finance' and tg_op='UPDATE' and tg_table_name in ('clinical_records','encounters') then return new; end if;
 if tg_table_name='business_state' then
   area:=new.module;
   if tg_op='UPDATE' and (old.business_id,old.module,old.state_key) is distinct from (new.business_id,new.module,new.state_key) then raise exception 'Identificação inválida'; end if;
   if new.state_key like 'gest-client-documents-%' then area:='clinical'; end if;
   if new.state_key in ('gest-automatic-campaigns','state:Atendimento:message-automation-settings','state:Atendimento:templates','state:Atendimento:virtual-replies','gest-support-templates','gest-message-automation-settings') then raise exception 'Apenas a administração configura automações.'; end if;
 elsif tg_table_name='business_records' then area:=new.module;
 elsif tg_table_name='clinical_records' or tg_table_name='encounters' then area:='clinical';
 elsif tg_table_name='clock_events' then area:='time_clock';
 end if;
 c:=private.allowed_action(b,area,'create'); e:=private.allowed_action(b,area,'edit'); d:=private.allowed_action(b,area,'delete');
 if not (c or e or d) then raise exception 'Seu perfil não permite esta alteração.' using errcode='42501'; end if;
 if c and e and d then return new; end if;
 if tg_table_name<>'business_state' then
   if (tg_op='INSERT' and c) or (tg_op='UPDATE' and e) then return new; end if;
 else
   if old.value is not distinct from new.value then return new; end if;
   prev:=old.value::jsonb; nxt:=new.value::jsonb;
   if jsonb_typeof(nxt)='array' and (prev is null or jsonb_typeof(prev)='array') then
     with rows as (
       select side, item, case jsonb_typeof(item) when 'object' then coalesce(item->>'id',item->>'number',item::text)
         when 'array' then coalesce(item->>0,item::text) else item::text end k
       from (values(1,prev),(2,nxt)) v(side,items) cross join lateral jsonb_array_elements(items) t(item)
     ), numbered as (select *,row_number() over(partition by side,k order by item) n from rows)
     select bool_or(a.k is null),bool_or(a.k is not null and z.k is not null and a.item<>z.item),bool_or(z.k is null)
       into requires_create,requires_edit,requires_delete
       from (select * from numbered where side=1) a full join (select * from numbered where side=2) z using(k,n);
   else
     requires_create:=prev is null; requires_edit:=prev is not null and nxt is not null and nxt<>'null'; requires_delete:=nxt is null or nxt='null';
   end if;
   if not (coalesce(requires_create,false) and not c or coalesce(requires_edit,false) and not e or coalesce(requires_delete,false) and not d) then return new; end if;
 end if;
 raise exception 'Seu perfil não permite esta alteração.' using errcode='42501';
end $$;
revoke all on function private.guard_member_write() from public,anon,authenticated;


create or replace function private.complete_reception_callback() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  completed text[];
  contacts jsonb;
  resolved jsonb;
  events jsonb;
  actor text;
  finished timestamptz := statement_timestamp();
  previous_flow text := coalesce(current_setting('docclin.workflow',true),'');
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

  perform set_config('docclin.workflow','callback',true);
  update public.business_state set value=resolved::text
    where business_id=new.business_id and state_key='state:Atendimento:contacts';

  -- Preserve manual follow-ups and the first completion of each task.
  update public.business_state set value=(events || coalesce(value::jsonb,'{}'::jsonb))::text
    where business_id=new.business_id and state_key='gest-contact-journeys';
  if not found then
    insert into public.business_state(business_id,state_key,module,value)
      values(new.business_id,'gest-contact-journeys','crm',events::text);
  end if;
  perform set_config('docclin.workflow',previous_flow,true);
  return new;
end $$;
revoke all on function private.complete_reception_callback() from public,anon,authenticated;
