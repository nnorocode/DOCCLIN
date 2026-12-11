begin;

create function private.invalidate_reconciliation_on_reversal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reversed_ids text[];
begin
  select array_agg(previous.part->>'id')
  into reversed_ids
  from jsonb_array_elements(old.data->'installments') previous(part)
  where previous.part->>'status' = 'paid'
    and (
      coalesce((new.data->>'cancelled')::boolean, false)
      or not exists (
        select 1
        from jsonb_array_elements(new.data->'installments') current_part(part)
        where current_part.part->>'id' = previous.part->>'id'
          and current_part.part->>'status' = 'paid'
          and current_part.part->>'settledAt' is not distinct from previous.part->>'settledAt'
      )
    );

  if reversed_ids is not null then
    update public.business_state state
    set value = (state.value::jsonb - reversed_ids)::text
    where state.business_id = new.business_id
      and state.state_key = 'state:Financeiro:bank-reconciled'
      and jsonb_typeof(state.value::jsonb) = 'array'
      and state.value::jsonb ?| reversed_ids;
  end if;
  return new;
end;
$$;

revoke all on function private.invalidate_reconciliation_on_reversal() from public, anon, authenticated;

create trigger invalidate_reconciliation_on_reversal
after update of data on public.financial_transactions
for each row when (old.data is distinct from new.data)
execute function private.invalidate_reconciliation_on_reversal();

commit;
