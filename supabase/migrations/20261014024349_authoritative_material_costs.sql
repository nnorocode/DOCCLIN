begin;
create or replace function public.finalize_encounter(business uuid, patient text, document jsonb, encounter jsonb, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare clinical public.clinical_records; previous public.encounters; entry jsonb; stock jsonb; agenda jsonb; rows jsonb; row jsonb;
 consumptions jsonb:='{}'; stock_id text; quantity numeric; available numeric; amount bigint; parts integer; n integer;
 installments jsonb:='[]'; transaction jsonb; total numeric; gross numeric; cost numeric; discounted numeric;
 encounter_id uuid:=(encounter->>'id')::uuid; appointment text:=nullif(encounter->>'appointmentId','');
 due date; first_due date; key text; idx integer; line jsonb; today date; settings jsonb; material_cost numeric:=0; unit_cost numeric;
begin
 if auth.uid() is null or not private.module_allowed(business,'clinical') then raise exception 'Permission denied'; end if;
 if document->>'patientId' is distinct from patient then raise exception 'Patient identity mismatch'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into previous from public.encounters where business_id=business and (id=encounter_id or (appointment is not null and appointment_id=appointment)) limit 1;
 if previous.id is not null then
  if previous.patient_id<>patient then raise exception 'Agendamento já vinculado a outro paciente.'; end if;
  select * into clinical from public.clinical_records where business_id=business and patient_id=patient;
  return jsonb_build_object('data',clinical.data,'version',clinical.version,'already_finalized',true);
 end if;
 select * into clinical from public.clinical_records where business_id=business and patient_id=patient for update;
 if clinical.id is null or clinical.version<>expected_version then raise exception 'Registro alterado por outra pessoa. Recarregue antes de finalizar.'; end if;
 if document->>'patientId'<>patient or coalesce(document->'encounters','[]')<>coalesce(clinical.data->'encounters','[]') then raise exception 'Invalid clinical snapshot'; end if;
 if coalesce(trim(encounter->>'service'),'')='' then raise exception 'Selecione o serviço realizado.'; end if;
 if coalesce(encounter->'coverage'->>'kind','')='Plano' and coalesce(trim(encounter->'coverage'->>'insurer'),'')='' then raise exception 'Informe o convênio.'; end if;
 select coalesce(value::jsonb,'{}') into settings from public.business_state where business_id=business and state_key='gest-business-settings';
 today:=(now() at time zone coalesce(nullif(settings->>'timezone',''),'America/Manaus'))::date;
 perform 1 from public.business_state where business_id=business and state_key in ('gest-agenda-events','gest-stock-records') order by state_key for update;
 select value::jsonb into agenda from public.business_state where business_id=business and state_key='gest-agenda-events';
 if appointment is not null and not exists(select 1 from jsonb_array_elements(coalesce(agenda,'[]')) a where a->>'id'=appointment and a->>'patientId'=patient and coalesce(a->>'status','pending') not in ('canceled','cancelled','completed')) then raise exception 'Agendamento inválido, cancelado ou já concluído.'; end if;
 select value::jsonb into stock from public.business_state where business_id=business and state_key='gest-stock-records';
 stock:=coalesce(stock,'[]');
 for entry in select * from jsonb_array_elements(coalesce(encounter->'order'->'materials','[]')) loop
  stock_id:=entry->>'id'; quantity:=(entry->>'quantity')::numeric;
  if stock_id is null or quantity<=0 or quantity<>round(quantity,3) then raise exception 'Quantidade de material inválida.'; end if;
  consumptions:=jsonb_set(consumptions,array[stock_id],to_jsonb(coalesce((consumptions->>stock_id)::numeric,0)+quantity));
 end loop;
 for entry in select * from jsonb_array_elements(coalesce(encounter->'products','[]')) loop
  stock_id:=entry->>'stockId';
  if stock_id is null then raise exception 'Selecione o produto e lote cadastrados no estoque.'; end if;
  if not consumptions ? stock_id then consumptions:=jsonb_set(consumptions,array[stock_id],to_jsonb(coalesce((entry->>'quantity')::numeric,1))); end if;
 end loop;
 for key in select jsonb_object_keys(consumptions) order by 1 loop
  select value,ordinality::integer-1 into row,idx from jsonb_array_elements(stock) with ordinality where value->>0=key;
  if row is null then raise exception 'Material não encontrado no estoque: %',key; end if;
  quantity:=(consumptions->>key)::numeric;
  if quantity<=0 then raise exception 'Quantidade de material inválida.'; end if;
  if coalesce(row->>7,'')='' or coalesce(row->>8,'')='' then raise exception 'Informe lote e validade do material %.',row->>1; end if;
  if (row->>8)::date<today then raise exception 'Lote vencido: %.',row->>1; end if;
  unit_cost:=(case when position(',' in row->>5)>0 then replace(replace(regexp_replace(row->>5,'[^0-9,.]','','g'),'.',''),',','.') else regexp_replace(row->>5,'[^0-9.]','','g') end)::numeric;
  if unit_cost is null or unit_cost<0 then raise exception 'Informe o custo unitário do material %.',row->>1; end if;
  material_cost:=material_cost+unit_cost*quantity;
  available:=replace(substring(row->>3 from '^\s*([0-9]+(?:[.,][0-9]+)?)'),',','.')::numeric;
  if available is null or available<quantity then raise exception 'Saldo insuficiente: %.',row->>1; end if;
  stock:=jsonb_set(stock,array[idx::text,'3'],to_jsonb((available-quantity)::text));
 end loop;
 parts:=coalesce((encounter->>'installments')::integer,1);
 if parts not between 1 and 12 then raise exception 'Número de parcelas inválido.'; end if;
 if jsonb_array_length(coalesce(encounter->'order'->'lines','[]'))>0 then
  gross:=0; cost:=0;
  for line in select * from jsonb_array_elements(encounter->'order'->'lines') loop
   if (line->>'quantity')::numeric<=0 or (line->>'price')::numeric<0 or (line->>'cost')::numeric<0 then raise exception 'Serviço com valor ou quantidade inválidos.'; end if;
   gross:=gross+(line->>'quantity')::numeric*(line->>'price')::numeric;
   cost:=cost+coalesce((line->>'cost')::numeric,0)*(line->>'quantity')::numeric;
  end loop;
  discounted:=coalesce((encounter->'order'->>'discount')::numeric,0);
  if discounted<0 or discounted>100 then raise exception 'Desconto inválido.'; end if;
  total:=round(gross*(1-discounted/100),2);
 else total:=round(coalesce((encounter->>'amount')::numeric,0),2); cost:=0;
 end if;
 cost:=greatest(cost,material_cost);
 if total is null or total<0 or cost<0 or coalesce((encounter->'order'->>'fee')::numeric,0) not between 0 and 100 then raise exception 'Valor do atendimento inválido.'; end if;
 amount:=round(total*100); first_due:=today;
 encounter:=encounter||jsonb_build_object('order',coalesce(encounter->'order','{}')||jsonb_build_object('cost',cost,'total',total,'lines',coalesce(encounter->'order'->'lines','[]')),'amount',total,'date',today::text,'registeredAt',now(),'paymentStatus','pending','paidDates','{}'::jsonb,'cancelledInstallments','[]'::jsonb);
 insert into public.encounters(business_id,id,patient_id,appointment_id,data) values(business,encounter_id,patient,appointment,encounter);
 for key in select jsonb_object_keys(consumptions) loop
  select value into row from jsonb_array_elements(stock) where value->>0=key;
  insert into public.inventory_movements(business_id,encounter_id,stock_id,lot,expiry,quantity) values(business,encounter_id,key,row->>7,(row->>8)::date,(consumptions->>key)::numeric);
 end loop;
 if amount>0 then
  for n in 1..parts loop
   due:=least((date_trunc('month',first_due)::date+make_interval(months=>n-1)+make_interval(days=>extract(day from first_due)::integer-1))::date,(date_trunc('month',first_due)::date+make_interval(months=>n)-interval '1 day')::date);
   installments:=installments||jsonb_build_array(jsonb_build_object('id','CLIN-'||encounter_id||'-'||n,'transactionId','CLIN-'||encounter_id,'number',n,'total',parts,'amountCents',amount/parts+case when n=parts then amount%parts else 0 end,'dueDate',due::text,'status','pending'));
  end loop;
  transaction:=jsonb_build_object('id','CLIN-'||encounter_id,'description',encounter->>'service','kind','income','category','Atendimento clínico','source','clinical','customer',document->>'patientName','product',encounter->>'service','competenceDate',today::text,'grossCents',amount,'discountBps',0,'taxBps',0,'directCostCents',round(cost*100),'feeBps',round(coalesce((encounter->'order'->>'fee')::numeric,0)*100),'paymentMethod',encounter->>'paymentMethod','brand',encounter->>'cardBrand','installments',installments);
  insert into public.financial_transactions(business_id,id,source,encounter_id,amount_cents,data) values(business,'CLIN-'||encounter_id,'clinical',encounter_id,amount,transaction);
 end if;
 update public.clinical_records set data=(document-'draft')||jsonb_build_object('encounters',jsonb_build_array(encounter)||coalesce(clinical.data->'encounters','[]')) where id=clinical.id returning * into clinical;
 if appointment is not null then
  select jsonb_agg(case when a->>'id'=appointment then a||jsonb_build_object('status','completed') else a end) into agenda from jsonb_array_elements(agenda) a;
  update public.business_state set value=agenda::text where business_id=business and state_key='gest-agenda-events';
 end if;
 if consumptions<>'{}'::jsonb then update public.business_state set value=stock::text where business_id=business and state_key='gest-stock-records'; end if;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,auth.uid(),'encounter_finalized',encounter_id);
 return jsonb_build_object('data',clinical.data,'version',clinical.version,'already_finalized',false);
end $$;

commit;
