-- Direitos sobre os dados (LGPD): aceite dos termos, cancelamento do resumo pelo e-mail,
-- exclusão de conta de equipe, pedidos ao suporte e exclusão de paciente sem atendimento.
begin;
-- Nenhum perfil tem acesso direto a esta tabela; a proteção por linha fecha também um acesso futuro por engano.
alter table private.invitation_attempts enable row level security;

-- Aceite dos termos: data do servidor, uma linha por versão.
create table private.terms_acceptance (
 user_id uuid not null references auth.users(id) on delete cascade,
 version date not null, accepted_at timestamptz not null default now(),
 primary key(user_id,version)
);
alter table private.terms_acceptance enable row level security;
create function public.accept_terms(version date) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Acesso negado'; end if;
 if version is null or version not between date '2026-12-31' and current_date+1 then raise exception 'Versão inválida'; end if;
 insert into private.terms_acceptance(user_id,version) values(auth.uid(),accept_terms.version) on conflict do nothing;
end $$;
revoke all on function public.accept_terms(date) from public,anon,authenticated;
grant execute on function public.accept_terms(date) to authenticated;

-- Cancelamento do resumo semanal pelo link do e-mail, sem login. O código é aleatório e só desliga o envio.
alter table private.account_options add column cancel_code uuid not null default gen_random_uuid() unique;
create function public.weekly_cancel_code(biz uuid,person uuid) returns uuid language sql stable security definer set search_path='' as $$
 select cancel_code from private.account_options where business_id=biz and user_id=person
$$;
create function public.cancel_weekly_digest(code uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update private.account_options set weekly=false where cancel_code=code;
 return found;
end $$;
revoke all on function public.weekly_cancel_code(uuid,uuid),public.cancel_weekly_digest(uuid) from public,anon,authenticated;
grant execute on function public.weekly_cancel_code(uuid,uuid) to service_role;
grant execute on function public.cancel_weekly_digest(uuid) to anon,authenticated,service_role;

-- Pedidos que dependem da equipe Noro Code.
create table private.privacy_requests (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 kind text not null check(kind in ('closure','copy','other')), detail text not null default '' check(length(detail)<=1000),
 created_at timestamptz not null default now(), resolved_at timestamptz
);
create index privacy_requests_user on private.privacy_requests(user_id,created_at);
create index privacy_requests_business on private.privacy_requests(business_id);
alter table private.privacy_requests enable row level security;
-- `person` vem do login conferido pela função privacy-request; o navegador não chama estas rotinas.
create function public.open_privacy_request(person uuid,business uuid,kind text,detail text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.business_members; request uuid;
begin
 select m.* into member from public.business_members m where m.business_id=business and m.user_id=person and m.active;
 if not found or kind<>'other' and member.role<>'owner' then raise exception 'Acesso negado'; end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy:'||person::text,0));
 if (select count(*) from private.privacy_requests r where r.user_id=person and r.created_at>now()-interval '1 day')>=5 then raise exception 'Limite de pedidos por dia'; end if;
 insert into private.privacy_requests(user_id,business_id,kind,detail) values(person,business,open_privacy_request.kind,left(trim(coalesce(open_privacy_request.detail,'')),1000)) returning id into request;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,person,'privacy_request:'||open_privacy_request.kind,request);
 return jsonb_build_object('protocol',request,'name',member.display_name,'email',member.email,
  'clinic',(select name from public.businesses where id=business));
end $$;
-- Conta de equipe: sai o que identifica a pessoa. Os registros feitos por ela ficam na clínica, sem nome nem e-mail.
create function public.close_account(person uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.business_members where user_id=person and role='owner') then raise exception 'Conta de Diretor'; end if;
 insert into public.audit_events(business_id,actor_id,action,record_id)
 select business_id,person,'account_closed',id from public.business_members where user_id=person and email<>'';
 delete from public.module_permissions where member_id in (select id from public.business_members where user_id=person);
 delete from private.clinic_invitations where user_id=person;
 delete from private.account_options where user_id=person;
 update public.business_members set active=false,display_name='Conta excluída',email='',phone='' where user_id=person;
end $$;
revoke all on function public.open_privacy_request(uuid,uuid,text,text),public.close_account(uuid) from public,anon,authenticated;
grant execute on function public.open_privacy_request(uuid,uuid,text,text),public.close_account(uuid) to service_role;
-- O login excluído recebe um endereço embaralhado; ele não volta para o cadastro da equipe.
create or replace function private.sync_auth_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email is distinct from old.email then update public.business_members set email=new.email where user_id=new.id and email<>''; end if;
 return new;
end $$;

-- Exclusão definitiva de paciente cadastrado por engano ou que nunca foi atendido.
-- Havendo atendimento, agenda, documento ou valor, a clínica precisa guardar o registro (Lei 13.787/2018).
create function public.erase_patient(business uuid,patient text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare person jsonb; label text; number text; ties text[]:='{}'; people jsonb;
begin
 if coalesce(private.member_role(business),'') not in ('owner','admin') then raise exception 'Acesso negado'; end if;
 select s.value::jsonb into people from public.business_state s where s.business_id=business and s.state_key='gest-clients' for update;
 select p into person from jsonb_array_elements(people) p where p->>'id'=patient;
 if person is null or length(patient)<8 then raise exception 'Paciente não encontrado'; end if;
 label:=to_jsonb(trim(person->>'name'))::text;
 if exists(select from public.encounters e where e.business_id=business and e.patient_id=patient)
  or exists(select from public.clinical_records c cross join lateral jsonb_each(c.data) f where c.business_id=business and c.patient_id=patient
   and f.key not in ('patientId','patientName','coverage') and f.value not in ('""','[]','{}','null','false')) then ties:=ties||'Prontuário'::text; end if;
 if exists(select from public.financial_transactions t where t.business_id=business and (strpos(t.data::text,patient)>0 or strpos(t.data::text,label)>0)) then ties:=ties||'Financeiro'::text; end if;
 select ties||coalesce(array_agg(distinct s.module),'{}') into ties from public.business_state s
  where s.business_id=business and s.state_key<>'gest-clients' and s.value is not null and (strpos(s.value,patient)>0 or strpos(s.value,label)>0);
 if cardinality(ties)>0 then return jsonb_build_object('erased',false,'ties',to_jsonb(ties)); end if;

 delete from public.clinical_records c where c.business_id=business and c.patient_id=patient;
 update public.business_state s set value=(select coalesce(jsonb_agg(p order by n),'[]')::text from jsonb_array_elements(people) with ordinality x(p,n) where p->>'id'<>patient)
  where s.business_id=business and s.state_key='gest-clients';
 -- As versões antigas também guardavam o cadastro.
 update public.business_state_history h set value=(select coalesce(jsonb_agg(p order by n),'[]')::text from jsonb_array_elements(h.value::jsonb) with ordinality x(p,n) where strpos(p::text,patient)=0)
  where h.business_id=business and strpos(h.value,patient)>0 and jsonb_typeof(h.value::jsonb)='array';
 -- Conversas do mesmo telefone, se nenhum outro paciente usar o número. O nono dígito varia no WhatsApp.
 number:=private.phone_match(person->>'phone');
 if number is not null and not exists(select from jsonb_array_elements(people) p where p->>'id'<>patient and private.phone_match(p->>'phone')=number) then
  delete from public.doc_reception_queue q where q.business_id=business and private.phone_match(q.phone)=number;
  delete from public.doc_reception_threads t where t.business_id=business and private.phone_match(t.phone)=number;
  delete from public.clinic_whatsapp_messages m where m.business_id=business and private.phone_match(m.recipient)=number;
 end if;
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'patient_erased');
 return jsonb_build_object('erased',true);
end $$;
create function private.phone_match(raw text) returns text language sql immutable set search_path='' as $$
 select case when length(d)>=10 then left(d,2)||right(d,8) end
 from (select regexp_replace(regexp_replace(coalesce(raw,''),'\D','','g'),'^55(?=\d{10,11}$)','') d) digits
$$;
revoke all on function public.erase_patient(uuid,text),private.phone_match(text) from public,anon,authenticated;
grant execute on function public.erase_patient(uuid,text) to authenticated;
commit;
