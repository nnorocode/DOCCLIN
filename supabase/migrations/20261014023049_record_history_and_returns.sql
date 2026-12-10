begin;
create table public.business_state_history (
 id bigint generated always as identity primary key, business_id uuid not null references public.businesses(id),
 state_key text not null, module text not null, version integer not null, value text,
 actor_id uuid not null references auth.users(id), at timestamptz not null default now(),
 unique(business_id,state_key,version)
);
create index state_history_actor_idx on public.business_state_history(actor_id);
alter table public.business_state_history enable row level security;
revoke all on public.business_state_history from public,anon,authenticated;
grant select on public.business_state_history to authenticated;
create policy state_history_read on public.business_state_history for select to authenticated using(private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant','time_clock') or private.member_role(business_id) in ('owner','admin')));
create function private.capture_state_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.business_state_history(business_id,state_key,module,version,value,actor_id) values(new.business_id,new.state_key,new.module,new.version,new.value,auth.uid());
 return new;
end $$;
create trigger capture_state_history after insert or update on public.business_state for each row execute function private.capture_state_history();
create function private.guard_state_records() returns trigger language plpgsql security definer set search_path='' as $$
declare entry public.encounters;
begin
 if new.state_key='gest-clients' then
  if exists(select 1 from public.clinical_records r where r.business_id=new.business_id and not exists(select 1 from jsonb_array_elements(coalesce(new.value::jsonb,'[]')) c where c->>'id'=r.patient_id)) then raise exception 'Cliente com prontuário não pode ser excluído. Altere o status para Inativo.'; end if;
 end if;
 if new.state_key='gest-agenda-events' then
  for entry in select * from public.encounters where business_id=new.business_id and appointment_id is not null loop
   if not exists(select 1 from jsonb_array_elements(coalesce(new.value::jsonb,'[]')) event where event->>'id'=entry.appointment_id and event->>'patientId'=entry.patient_id and event->>'status'='completed') then raise exception 'Agendamento finalizado não pode ser apagado, reaberto ou vinculado a outro paciente.'; end if;
  end loop;
 end if;
 return new;
end $$;
create trigger guard_state_records before insert or update on public.business_state for each row execute function private.guard_state_records();
create function private.create_return_task() returns trigger language plpgsql security definer set search_path='' as $$
declare due date; tasks jsonb; task jsonb; patient_name text;
begin
 if nullif(new.data->>'returnDate','') is null then return new; end if;
 due:=(new.data->>'returnDate')::date;
 if due<(new.data->>'date')::date then raise exception 'Retorno anterior ao atendimento.'; end if;
 select data->>'patientName' into patient_name from public.clinical_records where business_id=new.business_id and patient_id=new.patient_id;
 select value::jsonb into tasks from public.business_state where business_id=new.business_id and state_key='state:Tarefas:cards' for update;
 task:=jsonb_build_object('id','return-'||new.id,'title','Agendar retorno de '||patient_name,'detail','Confirmar disponibilidade e horário com o cliente.','owner','','due',due::text,'priority','Média','stage','A fazer','daysInStage',0,'comments','[]'::jsonb,'files','[]'::jsonb,'createdAt',now());
 insert into public.business_state(business_id,state_key,module,value) values(new.business_id,'state:Tarefas:cards','tasks',(jsonb_build_array(task)||coalesce(tasks,'[]'))::text)
 on conflict(business_id,state_key) do update set value=excluded.value;
 return new;
end $$;
create trigger create_return_task after insert on public.encounters for each row execute function private.create_return_task();
commit;
