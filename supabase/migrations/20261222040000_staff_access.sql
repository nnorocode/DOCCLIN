-- Keep module grants as the viewing gate. Missing action overrides preserve legacy rights.
alter table public.module_permissions drop constraint known_module;
alter table public.module_permissions add constraint known_module check (
 module ~ '^(home|assistant|agenda|tasks|projects|clients|clinical|crm|support|proposals|sales|catalog|inventory|maintenance|documents|work_orders|purchases|suppliers|finance|pricing|reports|team|time_clock|investments|onboarding|store|settings)(:(create|edit|delete))?$');

create function private.allowed_action(b uuid, area text, op text)
returns boolean language sql stable security definer set search_path='' as $$
 select private.module_allowed(b,area) and (
 private.member_role(b) in ('owner','admin') or coalesce(
 (select p.allowed from public.module_permissions p join public.business_members m on p.member_id=m.id and p.business_id=m.business_id
 where p.business_id=b and m.user_id=auth.uid() and m.active and p.module=area||':'||op),
 not (area='catalog' and private.member_role(b)='reception')))
$$;
revoke all on function private.allowed_action(uuid,text,text) from public,anon;
grant execute on function private.allowed_action(uuid,text,text) to authenticated;

-- Compare collection rows by stable ID, including simultaneous inserts, edits and removals.
create function private.guard_member_write() returns trigger language plpgsql security definer set search_path='' as $$
declare b uuid; area text; prev jsonb; nxt jsonb; c boolean; e boolean; d boolean; requires_create boolean; requires_edit boolean; requires_delete boolean;
begin
 if auth.uid() is null then return new; end if;
 b:=new.business_id;
 if private.member_role(b) in ('admin','owner') then return new; end if;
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
do $$ declare t text; begin
 foreach t in array array['business_state','business_records','clinical_records','encounters','clock_events'] loop
 execute format('create trigger check_member_action before insert or update on public.%I for each row execute function private.guard_member_write()',t);
 end loop;
end $$;
create policy record_removal on public.business_records as restrictive for delete to authenticated using(private.allowed_action(business_id,module,'delete'));
create policy record_change on public.business_records as restrictive for update to authenticated using(private.allowed_action(business_id,module,'edit'));
create policy file_creation on storage.objects as restrictive for insert to authenticated with check (
 case when bucket_id='app-files' then private.allowed_action(split_part(name,'/',1)::uuid,split_part(name,'/',2),'create') or private.allowed_action(split_part(name,'/',1)::uuid,split_part(name,'/',2),'edit') else true end);

CREATE OR REPLACE FUNCTION private.clinic_invitation(accept_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare inv private.clinic_invitations; member uuid; module_name text; clinic text;
begin
 if auth.uid() is null then raise exception 'Acesso negado'; end if;
 select i.* into inv from private.clinic_invitations i
 join auth.users u on u.id=i.user_id and lower(u.email)=i.email and u.email_confirmed_at is not null
 join public.business_members a on a.business_id=i.business_id and a.user_id=i.invited_by and a.active and a.role in ('owner','admin')
 where i.user_id=auth.uid() and i.expires_at>now() and (accept_id is null or i.id=accept_id)
 order by i.expires_at desc limit 1 for update of i;
 if not found then return null; end if;
 select name into clinic from public.businesses where id=inv.business_id and status='approved';
 if not found then return null; end if;
 if accept_id is null then return jsonb_build_object('id',inv.id,'clinic',clinic,'role',inv.role); end if;
 if not exists(select from auth.users where id=auth.uid() and coalesce(encrypted_password,'')<>'') then raise exception 'Defina sua senha'; end if;
 insert into public.business_members(business_id,user_id,display_name,email,role)
 values(inv.business_id,inv.user_id,inv.display_name,inv.email,inv.role)
 on conflict (business_id,user_id) do update
 set active=true,display_name=excluded.display_name,email=excluded.email,role=excluded.role
 where not business_members.active and business_members.role<>'owner'
 returning id into member;
 if member is null then return null; end if;
 delete from public.module_permissions where member_id=member;
 foreach module_name in array (case when inv.role='reception' then array['agenda','tasks','clients','crm','support','catalog','time_clock'] when inv.role='employee' then array['agenda','clients','clinical','support','catalog','time_clock'] else array[]::text[] end) loop
  insert into public.module_permissions(business_id,member_id,module,allowed) values(inv.business_id,member,module_name,true);
 end loop;
 delete from private.clinic_invitations where id=inv.id;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(inv.business_id,auth.uid(),'member_invitation_accepted',member);
 return jsonb_build_object('accepted',true);
end $function$;

-- Only update existing reception accounts of the test clinic.
insert into public.module_permissions(business_id,member_id,module,allowed)
select m.business_id,m.id,k,k<>'clinical' from public.business_members m
cross join unnest(array['tasks','crm','support','catalog','clinical']) k
where m.business_id='8ef4b6a8-a7ed-41fa-8ffc-e8ebb86b024f' and m.active and m.role='reception'
on conflict(member_id,module) do update set allowed=excluded.allowed;

CREATE OR REPLACE FUNCTION public.assistant_status(business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare config public.assistant_config; day date; month date; daily integer; monthly integer; insight jsonb;
begin
 if not exists(select 1 from public.business_members m join public.businesses b on b.id=m.business_id
   where m.business_id=business and m.user_id=auth.uid() and m.active and b.status='approved'
     and (b.trial_ends_at is null or b.trial_ends_at>now())) then raise exception 'Acesso negado.'; end if;
 select * into config from public.assistant_config where business_id=business;
 day:=(now() at time zone coalesce(config.timezone,'America/Sao_Paulo'))::date; month:=date_trunc('month',day)::date;
 select count(*) filter(where local_day=day), count(*) into daily,monthly from public.assistant_requests where business_id=business and kind='chat' and local_month=month and (status='succeeded' or (status='running' and lease_until>now()));
 if private.assistant_manager(business) then
 select jsonb_build_object('cards',cards,'indicators',indicators,'generatedAt',generated_at,'day',local_day,'stale',local_day<>day) into insight from public.assistant_insights where business_id=business order by local_day desc limit 1;
 end if;
 return jsonb_build_object('management',private.assistant_manager(business),'enabled',coalesce(config.enabled,false),'timezone',coalesce(config.timezone,'America/Sao_Paulo'),'dailyRemaining',greatest(0,coalesce(config.daily_limit,30)-daily),'monthlyRemaining',greatest(0,coalesce(config.monthly_limit,300)+coalesce(config.extra_questions,0)-monthly),'dailyLimit',coalesce(config.daily_limit,30),'monthlyLimit',coalesce(config.monthly_limit,300)+coalesce(config.extra_questions,0),'dailyReset',((day+1)::timestamp at time zone coalesce(config.timezone,'America/Sao_Paulo')),'monthlyReset',((month+interval '1 month')::timestamp at time zone coalesce(config.timezone,'America/Sao_Paulo')),'insight',insight);
end $function$;

CREATE OR REPLACE FUNCTION public.reserve_assistant_question(business uuid, request_id uuid, question text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare status jsonb; existing public.assistant_requests; client jsonb; day date;
begin
 if request_id is null or question is null or length(trim(question)) not between 1 and 2000 then raise exception 'Pergunta inválida (máximo 2.000 caracteres).'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,1));
 status:=public.assistant_status(business);
 select * into existing from public.assistant_requests r where r.business_id=business and r.id=request_id;
 if existing.id is not null then
  if existing.actor_id is distinct from auth.uid() or existing.input_hash<>md5(question) then raise exception 'Identificador já utilizado.'; end if;
  if existing.status='running' and existing.lease_until<now() then
   update public.assistant_requests r set status='failed',error_code='expired',completed_at=now() where r.business_id=business and r.id=request_id;
   insert into public.assistant_attempts(business_id,request_id,attempt,kind,status) values(business,request_id,existing.attempt,existing.kind,'failed') on conflict do nothing;
   existing.status:='failed';
  end if;
  return jsonb_build_object('reserved',false,'status',existing.status,'answer',case when (status->>'management')::boolean then existing.answer end);
 end if;
 if not (status->>'enabled')::boolean then raise exception 'A IA ainda aguarda ativação.'; end if;
 if (status->>'dailyRemaining')::integer=0 or (status->>'monthlyRemaining')::integer=0 then return jsonb_build_object('reserved',false,'status','limit','quota',status); end if;
 -- Management questions must not carry client identifiers or clinical records.
 if question ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\m[0-9]{3}[. -]?[0-9]{3}[. -]?[0-9]{3}[- ]?[0-9]{2}\M|\m[0-9]{10,14}\M' then raise exception 'Remova dados pessoais da pergunta.'; end if;
 for client in select clients.value from public.business_state s,jsonb_array_elements(s.value::jsonb) clients where s.business_id=business and s.state_key='gest-clients' loop
  if (length(trim(client->>'name'))>=3 and strpos(lower(question),lower(trim(client->>'name')))>0) or (length(client->>'email')>=3 and strpos(lower(question),lower(client->>'email'))>0) then raise exception 'Faça perguntas sobre indicadores agregados, sem identificar pacientes.'; end if;
 end loop;
 day:=(now() at time zone (status->>'timezone'))::date;
 insert into public.assistant_requests(business_id,id,actor_id,kind,local_day,local_month,question,input_hash,status,lease_until) values(business,request_id,auth.uid(),'chat',day,date_trunc('month',day)::date,trim(question),md5(question),'running',now()+interval '2 minutes');
 return jsonb_build_object('reserved',true,'status','running','management',status->'management',
   'operations', (select coalesce(jsonb_object_agg(k.metric,jsonb_array_length(s.value::jsonb)),'{}'::jsonb)
     from (values ('agenda','gest-agenda-events','agendaRecords'),('clients','gest-clients','patientCount'),
       ('inventory','gest-stock-records','stockItems'),('crm','state:CRM:leads','crmLeads'),
       ('support','state:Atendimento:contacts','conversationContacts'),('tasks','state:Tarefas:records','taskCount')) k(module,key,metric)
     join public.business_state s on s.business_id=business and s.module=k.module and s.state_key=k.key
     where private.module_allowed(business,k.module) and jsonb_typeof(s.value::jsonb)='array'));
end $function$;
