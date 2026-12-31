-- Finalizar um atendimento grava Agenda, Estoque e Tarefas; baixar uma parcela clínica
-- grava o Prontuário. Quem executa o fluxo oficial não precisa de acesso direto a essas
-- telas. O fluxo continua exigindo a permissão de origem (Prontuário ou Financeiro) e a
-- marca vale só durante a chamada, para os destinos listados aqui.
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

alter function private.finalize_encounter_v1(uuid,text,jsonb,jsonb,integer) rename to finalize_encounter_base;
create function private.finalize_encounter_v1(business uuid, patient text, document jsonb, encounter jsonb, expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform set_config('docclin.workflow','clinical',true);
 result:=private.finalize_encounter_base(business,patient,document,encounter,expected_version);
 perform set_config('docclin.workflow','',true);
 return result;
end $$;
revoke all on function private.finalize_encounter_base(uuid,text,jsonb,jsonb,integer),private.finalize_encounter_v1(uuid,text,jsonb,jsonb,integer) from public,anon,authenticated;

alter function public.settle_financial_installment(uuid,text,text,text,integer,date) rename to settle_financial_installment_base;
alter function public.settle_financial_installment_base(uuid,text,text,text,integer,date) set schema private;
create function public.settle_financial_installment(business uuid, transaction_id text, installment_id text, action text, expected_version integer, payment_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform set_config('docclin.workflow','finance',true);
 result:=private.settle_financial_installment_base(business,transaction_id,installment_id,action,expected_version,payment_date);
 perform set_config('docclin.workflow','',true);
 return result;
end $$;
revoke all on function private.settle_financial_installment_base(uuid,text,text,text,integer,date) from public,anon,authenticated;
revoke all on function public.settle_financial_installment(uuid,text,text,text,integer,date) from public,anon;
grant execute on function public.settle_financial_installment(uuid,text,text,text,integer,date) to authenticated;
