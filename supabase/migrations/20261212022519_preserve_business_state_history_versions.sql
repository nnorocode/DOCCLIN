create or replace function private.state_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.business_id <> old.business_id or new.state_key <> old.state_key or new.module <> old.module then
      raise exception 'Record ownership is immutable';
    end if;
    new.version := old.version + 1;
  else
    select coalesce(max(history.version), 0) + 1 into new.version
    from public.business_state_history as history
    where history.business_id = new.business_id and history.state_key = new.state_key;
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.audit_events (business_id, actor_id, action)
  values (new.business_id, auth.uid(), 'state_saved:' || new.state_key);
  return new;
end;
$$;
