begin;

alter table public.financial_transactions drop constraint financial_transactions_source_check;
alter table public.financial_transactions add constraint financial_transactions_source_check
  check (source in ('manual', 'sale', 'clinical', 'work_order'));

create table public.work_order_completions (
  business_id uuid not null references public.businesses(id),
  order_id text not null,
  record jsonb not null,
  materials jsonb not null,
  transaction_id text,
  completed_at timestamptz not null default now(),
  actor_id uuid not null default auth.uid() references auth.users(id),
  primary key (business_id, order_id),
  foreign key (business_id, transaction_id) references public.financial_transactions(business_id, id)
);
alter table public.work_order_completions enable row level security;
revoke all on public.work_order_completions from public, anon, authenticated;
grant select on public.work_order_completions to authenticated;
create policy work_order_completion_read on public.work_order_completions for select to authenticated
  using (private.module_allowed(business_id, 'work_orders')
     and (materials = '[]'::jsonb or private.module_allowed(business_id, 'inventory'))
     and (transaction_id is null or private.module_allowed(business_id, 'finance')));

create function private.guard_work_order_completion() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  old_rows jsonb := '[]';
begin
  if TG_OP = 'UPDATE' then old_rows := old.value::jsonb; end if;
  if exists (
    select 1 from public.work_order_completions c
    where c.business_id = new.business_id and (
      select count(*) from jsonb_array_elements(new.value::jsonb) e where e = c.record
    ) <> 1
  ) or exists (
    select 1 from jsonb_array_elements(new.value::jsonb) e
    join public.work_order_completions c on c.business_id = new.business_id and c.order_id = e->>0
    where e <> c.record
  ) then
    raise exception 'A ordem integrada está concluída e preserva o histórico de estoque e financeiro.';
  end if;
  if auth.uid() is not null and exists (
    select 1 from jsonb_array_elements(new.value::jsonb) e
    where e->>5 = 'Concluída'
      and not exists (select 1 from jsonb_array_elements(old_rows) previous where previous->>0 = e->>0 and previous->>5 = 'Concluída')
      and not exists (select 1 from public.work_order_completions c where c.business_id = new.business_id and c.record = e)
  ) then
    raise exception 'Use a finalização da ordem para integrar estoque e financeiro.';
  end if;
  return new;
end
$$;
revoke all on function private.guard_work_order_completion() from public, anon, authenticated;
create trigger guard_work_order_completion before insert or update on public.business_state
  for each row when (new.state_key = 'state:Ordens de Serviço:records')
  execute function private.guard_work_order_completion();

create function private.work_order_money(raw text) returns numeric
language plpgsql immutable set search_path='' as $$
declare cleaned text := regexp_replace(coalesce(raw, ''), '(^\s*R\$\s*|\s+$)', '', 'g');
begin
  if cleaned = '' then return 0; end if;
  if cleaned ~ '^[0-9]{1,3}(\.[0-9]{3})+(,[0-9]{1,2})?$' then cleaned := replace(cleaned, '.', ''); end if;
  if cleaned !~ '^\s*[0-9]{1,12}([.,][0-9]{1,2})?$' then raise exception 'Informe um valor monetário válido.'; end if;
  return replace(cleaned, ',', '.')::numeric;
end
$$;
revoke all on function private.work_order_money(text) from public, anon, authenticated;

create function public.complete_work_order(business uuid, entry jsonb, previous jsonb, fields jsonb, materials jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  order_key constant text := 'state:Ordens de Serviço:records';
  order_state public.business_state;
  stock_state public.business_state;
  existing jsonb;
  stock jsonb;
  orders jsonb;
  item jsonb;
  line record;
  item_index integer;
  quantity numeric;
  available numeric;
  amount bigint;
  material_cost bigint := 0;
  line_cost bigint;
  movements jsonb := '[]';
  ledger_id text;
  completed public.work_order_completions;
  target_order_id text := entry->>0;
  competence date;
  due date;
  today date := (now() at time zone 'America/Manaus')::date;
begin
  if auth.uid() is null or not private.module_allowed(business, 'work_orders') then raise exception 'Acesso negado a Ordens de Serviço.'; end if;
  if jsonb_typeof(entry) is distinct from 'array' or jsonb_array_length(entry) <> 12
    or jsonb_typeof(fields) is distinct from 'object' or jsonb_typeof(materials) is distinct from 'array'
    or jsonb_array_length(materials) > 100 or coalesce(length(target_order_id), 0) not between 1 and 100
    or entry->>5 is distinct from 'Concluída' or nullif(btrim(entry->>1), '') is null
    or exists (select 1 from jsonb_array_elements(entry) e where jsonb_typeof(e) <> 'string') then
    raise exception 'Ordem de serviço inválida.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(business::text, 0));
  select * into completed from public.work_order_completions c where c.business_id=business and c.order_id=target_order_id;
  if found then return jsonb_build_object('already_completed', true); end if;

  select * into order_state from public.business_state s where s.business_id=business and s.state_key=order_key for update;
  orders := coalesce(order_state.value::jsonb, '[]');
  select value into existing from jsonb_array_elements(orders) where value->>0=target_order_id;
  if existing->>5 = 'Concluída' then raise exception 'A ordem já foi concluída anteriormente.'; end if;
  if existing->>5 = 'Cancelada' then raise exception 'Reabra a ordem cancelada antes de concluir.'; end if;
  if existing is distinct from nullif(previous, 'null'::jsonb) then raise exception 'A ordem foi alterada. Recarregue antes de salvar.'; end if;

  amount := round(private.work_order_money(entry->>4) * 100);
  competence := (entry->>3)::date;
  due := coalesce(nullif(fields->>'Vencimento (opcional)', '')::date, competence);
  if competence is null then raise exception 'Informe a data da ordem.'; end if;
  if amount > 0 and not private.module_allowed(business, 'finance') then raise exception 'É preciso ter acesso ao Financeiro para concluir esta ordem.'; end if;

  if jsonb_array_length(materials) > 0 then
    if not private.module_allowed(business, 'inventory') then raise exception 'É preciso ter acesso ao Estoque para baixar os materiais.'; end if;
    if exists (select 1 from jsonb_array_elements(materials) m where coalesce(m->>'id', '') = ''
      or case when coalesce(m->>'quantity', '') ~ '^[0-9]{1,9}([.,][0-9]{1,3})?$' then replace(m->>'quantity', ',', '.')::numeric <= 0 else true end) then
      raise exception 'Selecione um material e informe uma quantidade válida.';
    end if;
    select * into stock_state from public.business_state s where s.business_id=business and s.state_key='gest-stock-records' for update;
    stock := coalesce(stock_state.value::jsonb, '[]');
    for line in
      select m->>'id' as stock_id, sum(replace(m->>'quantity', ',', '.')::numeric) as units
      from jsonb_array_elements(materials) m group by 1 order by 1
    loop
      select value, ord::integer - 1 into item, item_index from jsonb_array_elements(stock) with ordinality s(value,ord)
      where value->>0=line.stock_id;
      if item is null or coalesce(item->>6, '') in ('Inativo', 'Cancelado') then raise exception 'Material indisponível no estoque.'; end if;
      quantity := line.units;
      if quantity <= 0 then raise exception 'Informe uma quantidade positiva.'; end if;
      if nullif(item->>8, '')::date < today then raise exception 'Lote vencido: %.', item->>1; end if;
      available := replace(substring(item->>3 from '^\s*([0-9]+(?:[.,][0-9]+)?)'), ',', '.')::numeric;
      if available is null or available < quantity then raise exception 'Saldo insuficiente: %.', item->>1; end if;
      line_cost := round(quantity * private.work_order_money(item->>5) * 100);
      material_cost := material_cost + line_cost;
      stock := jsonb_set(stock, array[item_index::text, '3'], to_jsonb((available-quantity)::text));
      movements := movements || jsonb_build_array(jsonb_build_object(
        'stockId', line.stock_id, 'name', item->>1, 'lot', item->>7, 'expiry', item->>8,
        'quantity', quantity, 'costCents', line_cost));
    end loop;
    perform public.write_business_state(business,'gest-stock-records',stock::text,stock_state.version);
  end if;

  if amount > 0 then
    ledger_id := 'OS-' || target_order_id;
    insert into public.financial_transactions(business_id,id,source,amount_cents,data)
    values (business,ledger_id,'work_order',amount,jsonb_build_object(
      'id',ledger_id,'workOrderId',target_order_id,'description','Ordem de serviço · '||(entry->>1),
      'kind','income','source','work_order','category','Ordens de Serviço','customer',entry->>8,
      'competenceDate',competence,'grossCents',amount,'discountBps',0,'feeBps',0,'taxBps',0,
      'directCostCents',material_cost,'paymentMethod','A definir',
      'installments',private.receipt_parts(ledger_id,amount,1,due)));
  end if;

  entry := entry || jsonb_build_array('__fields:' || (fields || jsonb_build_object(
    '_completion','true',
    'Materiais baixados',coalesce((select string_agg(
      (m->>'name') || ' × ' || (m->>'quantity') || coalesce(' · lote ' || nullif(m->>'lot',''), ''), ', ')
      from jsonb_array_elements(movements) m),'Nenhum'),
    'Financeiro',coalesce(ledger_id,'Sem valor a receber')))::text);
  insert into public.work_order_completions(business_id,order_id,record,materials,transaction_id)
    values (business,target_order_id,entry,movements,ledger_id);
  if existing is null then orders := jsonb_build_array(entry) || orders;
  else
    select jsonb_agg(case when value->>0=target_order_id then entry else value end order by ord)
      into orders from jsonb_array_elements(orders) with ordinality s(value,ord);
  end if;
  perform public.write_business_state(business,order_key,orders::text,coalesce(order_state.version,0));
  insert into public.audit_events(business_id,actor_id,action,record_id)
    values (business,auth.uid(),'work_order_completed',case when pg_input_is_valid(target_order_id,'uuid') then target_order_id::uuid end);
  return jsonb_build_object('already_completed',false);
end
$$;
revoke all on function public.complete_work_order(uuid,jsonb,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.complete_work_order(uuid,jsonb,jsonb,jsonb,jsonb) to authenticated;

commit;
