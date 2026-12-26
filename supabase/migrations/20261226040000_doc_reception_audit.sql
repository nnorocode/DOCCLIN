alter table public.doc_reception_config add column manager uuid default auth.uid();
create function private.stamp_doc_manager() returns trigger language plpgsql set search_path='' as $$
begin new.manager:=auth.uid();return new;end $$;
create trigger doc_manager before update on public.doc_reception_config for each row execute function private.stamp_doc_manager();
create or replace function public.doc_reception_commit(b uuid, p text, rev bigint, job uuid, cfg jsonb, snapshot jsonb, changes jsonb, next_state jsonb, stop_ai boolean, close_case boolean, sim boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare k text; ver int; t public.doc_reception_threads; area text; actor uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(b::text,42));
 select * into t from public.doc_reception_threads where business_id=b and phone=p for update;
 if not found or t.human or t.revision<>rev then return false;end if;
 select c.manager into actor from public.doc_reception_config c join public.clinic_whatsapp_connections w using(business_id)
 join public.businesses org on org.id=b where c.business_id=b and c.config=cfg and cfg->>'active'='true' and w.dry_run=sim and org.plan='pro' and org.status='approved' and (org.trial_ends_at is null or org.trial_ends_at>now()) for share;
 if not found then return false;end if;
 if actor is null then return false;end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','service_role')::text,true);
 if not private.assistant_manager(b) then return false;end if;
 if job is not null then
  update public.doc_reception_queue q set status='done' from public.clinic_whatsapp_messages m where q.id=job and q.business_id=b and q.phone=p and q.status='pending' and q.simulation=sim and m.id=q.message and m.occurred_at>now()-interval '24 hours';
  if not found then return false;end if;
 elsif exists(select from public.doc_reception_queue where business_id=b and phone=p and status='pending') then return false;
 end if;
 for k in select jsonb_object_keys(snapshot) order by 1 loop
  select version into ver from public.business_state where business_id=b and state_key=k for update;
  if coalesce(ver,0)<>(snapshot->>k)::int then raise exception 'stale';end if;
 end loop;
 for k in select jsonb_object_keys(changes) order by 1 loop
  area:=case k when 'gest-clients' then 'clients' when 'gest-agenda-events' then 'agenda' when 'state:Atendimento:contacts' then 'support' when 'state:Atendimento:messages' then 'support' when 'state:CRM:leads' then 'crm' when 'state:Tarefas:cards' then 'tasks' end;
  if area is null or not snapshot?k then raise exception 'key';end if;
  if k='gest-agenda-events' and sim and exists(select from public.clinic_whatsapp_connections where business_id=b and not dry_run) then raise exception 'mode';end if;
  insert into public.audit_events(business_id,actor_id,action) values(b,actor,'doc_reception:'||k);
  insert into public.business_state(business_id,state_key,module,value) values(b,k,area,(changes->k)::text)
   on conflict(business_id,state_key) do update set value=excluded.value;
 end loop;
 update public.doc_reception_threads set revision=revision+1,human=stop_ai,state=next_state,
 deadline=case when stop_ai then null when close_case then now()+interval '1 day' else now()+make_interval(hours=>(cfg->>'hours')::int) end where business_id=b and phone=p;
 return true;
end $$;

