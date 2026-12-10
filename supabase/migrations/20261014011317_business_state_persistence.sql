-- Compatibility persistence for existing UI models; no demo rows are seeded.
begin;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
create index if not exists business_records_created_by_idx on public.business_records(created_by);
create index if not exists module_permissions_business_member_idx on public.module_permissions(business_id,member_id);

create function private.storage_module(state_key text) returns text
language sql immutable set search_path = '' as $$
 select case
 when state_key like 'state:%' then case split_part(state_key,':',2)
   when 'Início' then 'home' when 'Assistente' then 'assistant' when 'Agenda' then 'agenda'
   when 'Tarefas' then 'tasks' when 'Projetos' then 'projects' when 'Clientes' then 'clients'
   when 'Prontuário' then 'clinical' when 'CRM' then 'crm' when 'Atendimento' then 'support'
   when 'Propostas' then 'proposals' when 'Vendas' then 'sales' when 'Catálogo' then 'catalog'
   when 'Estoque' then 'inventory' when 'Manutenção' then 'maintenance' when 'Documentos' then 'documents'
   when 'Ordens de Serviço' then 'work_orders' when 'Compras' then 'purchases' when 'Fornecedores' then 'suppliers'
   when 'Financeiro' then 'finance' when 'Precificação' then 'pricing' when 'Relatórios' then 'reports'
   when 'Equipe' then 'team' when 'Ponto' then 'time_clock' when 'Investimentos' then 'investments'
   when 'Configurações' then 'settings' end
 when state_key ~ '^gest-client' then 'clients'
 when state_key ~ '^gest-agenda' then 'agenda'
 when state_key ~ '^gest-catalog|^gest-priced-catalog|^gest-lab-anatomy-material-links$' then 'catalog'
 when state_key ~ '^gest-stock' then 'inventory'
 when state_key ~ '^gest-document' then 'documents'
 when state_key ~ '^gest-maintenance' then 'maintenance'
 when state_key = 'gest-contact-journeys' then 'crm'
 when state_key = 'gest-automatic-campaigns' then 'support'
 when state_key = 'gest-purchase-watchlist' then 'purchases'
 when state_key = 'gest-time-clock' then 'time_clock'
 when state_key = 'gest-business-settings' then 'settings'
 when state_key ~ '^clinical-letterhead:|^clinical-recipe-' then 'clinical'
 when state_key like 'gest-record-documents-%' then private.storage_module('state:' || split_part(substr(state_key,23),'-',1) || ':attachments')
 end
$$;
revoke all on function private.storage_module(text) from public;
grant execute on function private.storage_module(text) to authenticated;

create table public.business_state (
 business_id uuid not null references public.businesses(id),
 state_key text not null check(length(state_key) between 1 and 240),
 module text not null,
 value text check(octet_length(value) <= 12582912),
 version integer not null default 1,
 updated_at timestamptz not null default now(),
 updated_by uuid not null default auth.uid() references auth.users(id),
 primary key(business_id,state_key),
 constraint storage_module_matches check(private.storage_module(state_key) is not null and module=private.storage_module(state_key))
);
create index business_state_actor_idx on public.business_state(updated_by);
create index business_state_module_idx on public.business_state(business_id,module);
alter table public.business_state enable row level security;
revoke all on public.business_state from public, anon, authenticated;
grant select, insert, update on public.business_state to authenticated;
create policy state_read on public.business_state for select to authenticated
 using(private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant') or private.member_role(business_id) in ('owner','admin')));
create policy state_create on public.business_state for insert to authenticated
 with check(updated_by=(select auth.uid()) and private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant') or private.member_role(business_id) in ('owner','admin')));
create policy state_update on public.business_state for update to authenticated
 using(private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant') or private.member_role(business_id) in ('owner','admin')))
 with check(updated_by=(select auth.uid()) and private.module_allowed(business_id,module) and (module not in ('settings','team','reports','home','assistant') or private.member_role(business_id) in ('owner','admin')));
create function private.state_stamp() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' then
   if new.business_id<>old.business_id or new.state_key<>old.state_key or new.module<>old.module then raise exception 'Record ownership is immutable'; end if;
   new.version:=old.version+1;
 else new.version:=1;
 end if;
 new.updated_at:=now(); new.updated_by:=auth.uid();
 insert into public.audit_events(business_id,actor_id,action) values(new.business_id,auth.uid(),'state_saved:'||new.state_key);
 return new;
end $$;
revoke all on function private.state_stamp() from public;
create trigger state_stamp before insert or update on public.business_state for each row execute function private.state_stamp();
commit;
