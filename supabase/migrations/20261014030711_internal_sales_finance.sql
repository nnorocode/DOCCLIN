begin;
create function private.sync_sales_finance() returns trigger language plpgsql security definer set search_path='' as $$
declare enabled boolean; entry jsonb; sale_id text; amount bigint; existing public.financial_transactions; transaction jsonb; fields jsonb; today date; due date; snapshot jsonb;
begin
 if new.state_key<>'state:Vendas:records' then return new; end if;
 select coalesce((value::jsonb->>'sales')::boolean,false) into enabled from public.business_state where business_id=new.business_id and state_key='state:Configurações:integrations';
 if not coalesce(enabled,false) then return new; end if;
 today:=(now() at time zone 'America/Manaus')::date;
 snapshot:=coalesce(new.value::jsonb,'[]');
 for entry in select * from jsonb_array_elements(snapshot) loop
  sale_id:='SALE-'||(entry->>0);
  select value into fields from jsonb_array_elements(entry) where value #>> '{}' like '__fields:%' limit 1;
  fields:=coalesce(substring(fields #>> '{}' from 10)::jsonb,'{}');
  amount:=round((case when position(',' in entry->>4)>0 then replace(replace(regexp_replace(entry->>4,'[^0-9,.]','','g'),'.',''),',','.') else regexp_replace(entry->>4,'[^0-9.]','','g') end)::numeric*100);
  if amount is null or amount<0 then raise exception 'Valor da venda inválido.'; end if;
  due:=coalesce(nullif(fields->>'Data','')::date,today);
  select * into existing from public.financial_transactions t where t.business_id=new.business_id and t.id=sale_id for update;
  if existing.id is not null then
   if existing.amount_cents<>amount and exists(select 1 from jsonb_array_elements(existing.data->'installments') part where part->>'status'='paid') then raise exception 'Estorne o recebimento antes de alterar o valor da venda.'; end if;
   if existing.amount_cents=amount then
    if coalesce((existing.data->>'cancelled')::boolean,false) then update public.financial_transactions t set data=t.data||jsonb_build_object('cancelled',false),version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=new.business_id and t.id=sale_id; end if;
    continue;
   end if;
  end if;
  transaction:=jsonb_build_object('id',sale_id,'source','sale','kind','income','description','Venda · '||(entry->>1),'customer',entry->>1,'category','Vendas','competenceDate',due::text,'grossCents',amount,'discountBps',0,'taxBps',0,'feeBps',0,'directCostCents',0,'paymentMethod',coalesce(nullif(fields->>'Pagamento',''),'A definir'),'installments',jsonb_build_array(jsonb_build_object('id',sale_id||'-1','transactionId',sale_id,'number',1,'total',1,'amountCents',amount,'dueDate',due::text,'status','pending')));
  insert into public.financial_transactions(business_id,id,source,amount_cents,data) values(new.business_id,sale_id,'sale',amount,transaction)
  on conflict(business_id,id) do update set amount_cents=excluded.amount_cents,data=excluded.data,version=financial_transactions.version+1,updated_at=now(),actor_id=auth.uid();
 end loop;
 for existing in select * from public.financial_transactions t where t.business_id=new.business_id and t.source='sale' and not coalesce((t.data->>'cancelled')::boolean,false) for update loop
  if not exists(select 1 from jsonb_array_elements(snapshot) sale where 'SALE-'||(sale->>0)=existing.id) then
   if exists(select 1 from jsonb_array_elements(existing.data->'installments') part where part->>'status'='paid') then raise exception 'Estorne os recebimentos antes de excluir a venda.'; end if;
   update public.financial_transactions t set data=t.data||jsonb_build_object('cancelled',true),version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=new.business_id and t.id=existing.id;
  end if;
 end loop;
 return new;
end $$;
create trigger sync_sales_finance after insert or update on public.business_state for each row execute function private.sync_sales_finance();
alter policy financial_read on public.financial_transactions using(private.module_allowed(business_id,'finance') or (source='sale' and private.module_allowed(business_id,'sales')));
commit;
