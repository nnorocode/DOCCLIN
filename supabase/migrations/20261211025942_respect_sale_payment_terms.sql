begin;

create or replace function private.sync_sales_finance() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 enabled boolean;
 entry jsonb;
 previous_snapshot jsonb := '[]';
 snapshot jsonb;
 sale_id text;
 gross bigint;
 amount bigint;
 discount_bps integer;
 fee_bps integer;
 cost bigint;
 parts integer;
 due date;
 cancelled boolean;
 existing public.financial_transactions;
 transaction jsonb;
 installments jsonb;
 old_schedule jsonb;
 new_schedule jsonb;
 terms numeric[];
begin
 if new.state_key <> 'state:Vendas:records' then return new; end if;
 select (value::jsonb->>'sales')::boolean into enabled from public.business_state
 where business_id=new.business_id and state_key='state:Configurações:integrations';
 if not coalesce(enabled,false) then return new; end if;
 snapshot := coalesce(new.value::jsonb,'[]');
 if tg_op = 'UPDATE' then previous_snapshot := coalesce(old.value::jsonb,'[]'); end if;

 for entry in select value from jsonb_array_elements(snapshot) loop
  sale_id := 'SALE-' || (entry->>0);
  select * into existing from public.financial_transactions t
   where t.business_id=new.business_id and t.id=sale_id and t.source='sale' for update;
  -- An unrelated edit must not recalculate historical sales or their payments.
  if existing.id is not null and exists(select 1 from jsonb_array_elements(previous_snapshot) previous where previous=entry) then
   continue;
  end if;

  select array_agg(
   coalesce(nullif(case when position(',' in token)>0
     then replace(replace(token,'.',''),',','.') else token end,''),'0')::numeric
   order by ord
  ) into terms
  from unnest(array[entry->>4,entry->>6,entry->>7,entry->>9,entry->>10]) with ordinality as input(raw,ord)
  cross join lateral (select regexp_replace(case when raw like '__fields:%' then '' else coalesce(raw,'') end,'[^0-9,.-]','','g') as token) clean;
  if terms[1]<0 or terms[5]<0 or terms[4] not between 0 and 100 then
   raise exception 'Valor, custo ou taxa da venda inválido.';
  end if;
  gross := round(terms[1]*100);
  discount_bps := round(least(100,greatest(0,terms[2]))*100);
  parts := least(24,greatest(1,trunc(terms[3])))::integer;
  fee_bps := round(terms[4]*100);
  cost := round(terms[5]*100);
  amount := gross-round(gross::numeric*discount_bps/10000);
  due := case when (entry->>3) ~ '^\d{4}-\d{2}-\d{2}' then left(entry->>3,10)::date
              else coalesce((select nullif(substring(field #>> '{}' from 10)::jsonb->>'Data','')::date from jsonb_array_elements(entry) field where field #>> '{}' like '__fields:%' limit 1), (now() at time zone 'America/Manaus')::date) end;
  cancelled := coalesce((entry->>5) ~* '^cancelad[oa]$',false);

  select jsonb_agg(jsonb_build_object(
   'id',sale_id||'-'||n,'transactionId',sale_id,'number',n,'total',parts,
   'amountCents',amount/parts+case when n=parts then amount%parts else 0 end,
   'dueDate',least((m.first_day+make_interval(days=>extract(day from due)::integer-1))::date,
     (m.first_day+interval '1 month'-interval '1 day')::date)::text,
   'status','pending') order by n) into installments
  from generate_series(1,parts) n
  cross join lateral (select date_trunc('month',due)+make_interval(months=>n-1) as first_day) m;

  if existing.id is not null then
   select jsonb_agg(jsonb_build_array(part->'amountCents',part->'dueDate') order by ord) into old_schedule
   from jsonb_array_elements(existing.data->'installments') with ordinality as e(part,ord);
   select jsonb_agg(jsonb_build_array(part->'amountCents',part->'dueDate') order by ord) into new_schedule
   from jsonb_array_elements(installments) with ordinality as e(part,ord);
   if not cancelled and old_schedule is not distinct from new_schedule then
    installments := existing.data->'installments';
   elsif exists(select 1 from jsonb_array_elements(existing.data->'installments') part
                where part->>'status'='paid' or nullif(part->>'settledAt','') is not null) then
    raise exception 'Estorne os recebimentos antes de alterar ou cancelar a venda.';
   end if;
  end if;

  transaction := jsonb_build_object(
   'id',sale_id,'source','sale','kind','income','description','Venda · '||(entry->>1),
   'customer',nullif(entry->>8,''),'product',entry->>1,'category','Vendas',
   'competenceDate',due::text,'grossCents',gross,'discountBps',discount_bps,
   'taxBps',0,'feeBps',fee_bps,'directCostCents',cost,
   'paymentMethod',coalesce(nullif(entry->>2,''),'A definir'),
   'installments',installments,'cancelled',cancelled);

  insert into public.financial_transactions(business_id,id,source,amount_cents,data)
  values(new.business_id,sale_id,'sale',amount,transaction)
  on conflict(business_id,id) do update
  set amount_cents=excluded.amount_cents,data=excluded.data,version=financial_transactions.version+1,updated_at=now(),actor_id=auth.uid()
  where financial_transactions.source='sale';
 end loop;

 for existing in select * from public.financial_transactions t where t.business_id=new.business_id
  and t.source='sale' and not coalesce((t.data->>'cancelled')::boolean,false) for update loop
  if not exists(select 1 from jsonb_array_elements(snapshot) sale where 'SALE-'||(sale->>0)=existing.id) then
   if exists(select 1 from jsonb_array_elements(existing.data->'installments') part
             where part->>'status'='paid' or nullif(part->>'settledAt','') is not null) then
    raise exception 'Estorne os recebimentos antes de excluir a venda.';
   end if;
   update public.financial_transactions t set data=t.data||jsonb_build_object('cancelled',true),
    version=t.version+1,updated_at=now(),actor_id=auth.uid() where t.business_id=new.business_id and t.id=existing.id;
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.sync_sales_finance() from public,anon,authenticated;
commit;
