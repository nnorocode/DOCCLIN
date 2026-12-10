begin;
create function public.write_business_state(business uuid, state_key text, value text, expected_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare requested_module text; existing public.business_state; result public.business_state;
begin
 requested_module:=private.storage_module(state_key);
 if auth.uid() is null or requested_module is null or not private.module_allowed(business,requested_module)
 or (requested_module in ('settings','team','reports','home','assistant','time_clock') and private.member_role(business) not in ('owner','admin')) then raise exception 'Permission denied'; end if;
 if expected_version is null or expected_version<0 then raise exception 'Informe uma versão válida.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select * into existing from public.business_state s where s.business_id=business and s.state_key=write_business_state.state_key for update;
 if coalesce(existing.version,0)<>expected_version then raise exception 'Registro alterado por outra pessoa. Recarregue antes de salvar.'; end if;
 if existing.state_key is null then
  insert into public.business_state(business_id,state_key,module,value) values(business,state_key,requested_module,value) returning * into result;
 else
  update public.business_state s set value=write_business_state.value where s.business_id=business and s.state_key=write_business_state.state_key returning * into result;
 end if;
 return jsonb_build_object('state_key',result.state_key,'value',result.value,'version',result.version);
end $$;
revoke all on function public.write_business_state(uuid,text,text,integer) from public,anon;
grant execute on function public.write_business_state(uuid,text,text,integer) to authenticated;
revoke insert,update on public.business_state from authenticated;
commit;
