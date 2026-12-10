begin;
create or replace function public.claim_assistant_jobs() returns setof public.assistant_requests language plpgsql security definer set search_path='' as $$
begin
 -- A global single worker lease keeps the initial low-throughput provider tier safe.
 perform pg_advisory_xact_lock(hashtextextended('docclin-assistant-worker',0));
 if exists(select 1 from public.assistant_requests where kind='insight' and status='running' and lease_until>now()) then return; end if;
 with expired as (update public.assistant_requests set status='failed',error_code='expired',completed_at=now() where status='running' and lease_until<now() returning *) insert into public.assistant_attempts(business_id,request_id,attempt,kind,status,input_tokens,output_tokens,cached_tokens) select business_id,id,attempt,kind,status,input_tokens,output_tokens,cached_tokens from expired on conflict do nothing;
 insert into public.assistant_requests(business_id,id,kind,local_day,local_month,input_hash,status)
 select c.business_id,gen_random_uuid(),'insight',(now() at time zone c.timezone)::date,date_trunc('month',now() at time zone c.timezone)::date,'daily','queued' from public.assistant_config c join public.businesses b on b.id=c.business_id where c.enabled and exists(select 1 from public.business_members m where m.business_id=c.business_id and m.active and m.role in ('owner','admin')) and b.status='approved' and (b.trial_ends_at is null or b.trial_ends_at>now()) on conflict do nothing;
 return query update public.assistant_requests r set status='running',lease_until=now()+interval '2 minutes',attempt=case when r.status='failed' then r.attempt+1 else r.attempt end where (r.business_id,r.id) in (select q.business_id,q.id from public.assistant_requests q join public.assistant_config c on c.business_id=q.business_id join public.businesses b on b.id=q.business_id where b.status='approved' and (b.trial_ends_at is null or b.trial_ends_at>now()) and exists(select 1 from public.business_members m where m.business_id=q.business_id and m.active and m.role in ('owner','admin')) and q.kind='insight' and c.enabled and q.local_day=(now() at time zone c.timezone)::date and (q.status='queued' or (q.status='failed' and q.attempt<2 and q.completed_at<now()-interval '10 minutes')) order by q.created_at limit 1 for update of q skip locked) returning r.*;
end $$;
commit;
