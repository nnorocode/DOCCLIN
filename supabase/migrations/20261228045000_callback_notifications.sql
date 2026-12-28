create table private.callback_reads (
 business_id uuid references public.businesses(id) on delete cascade,
 user_id uuid references auth.users(id) on delete cascade,
 notice text not null,
 primary key(business_id,user_id,notice)
);
alter table private.callback_reads enable row level security;
revoke all on private.callback_reads from public,anon,authenticated;

create function private.callback_notifications(b uuid, seen text[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  recipient uuid := auth.uid();
  alerts jsonb := public.doc_reception_alerts(b);
begin
  if recipient is null or alerts='[]'::jsonb then return '[]'; end if;
  -- Only current, authorized reminders can be acknowledged. A new date alerts again.
  if cardinality(seen)>0 then
    insert into private.callback_reads(business_id,user_id,notice)
    select b,recipient,(x->>'id')||':'||(x->>'due') from jsonb_array_elements(alerts) x
    where (x->>'id')||':'||(x->>'due') = any(seen)
    on conflict do nothing;
  end if;
  return (select jsonb_agg(x||jsonb_build_object('id',key,'unread',r.notice is null) order by x->>'due')
    from jsonb_array_elements(alerts) x
    cross join lateral (select (x->>'id')||':'||(x->>'due') as key) k
    left join private.callback_reads r on r.business_id=b and r.user_id=recipient and r.notice=k.key);
end $$;

create function public.callback_notifications(b uuid, seen text[] default '{}') returns jsonb
language sql security invoker set search_path='' as $$
 select private.callback_notifications(b,seen)
$$;
revoke all on function private.callback_notifications(uuid,text[]), public.callback_notifications(uuid,text[]) from public,anon;
grant execute on function private.callback_notifications(uuid,text[]), public.callback_notifications(uuid,text[]) to authenticated;
