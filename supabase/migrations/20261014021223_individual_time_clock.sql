begin;
create table public.clock_devices (
 business_id uuid not null, member_id uuid not null, device_hash text not null,
 bound_at timestamptz not null default now(), primary key(business_id,member_id),
 foreign key(business_id,member_id) references public.business_members(business_id,id)
);
create table public.clock_events (
 id uuid primary key, business_id uuid not null, member_id uuid not null,
 type text not null check(type in ('entrada','saída')), at timestamptz not null default now(),
 latitude double precision not null, longitude double precision not null, accuracy double precision not null,
 distance integer not null, place jsonb not null,
 foreign key(business_id,member_id) references public.business_members(business_id,id)
);
create index clock_events_member_idx on public.clock_events(business_id,member_id,at);
alter table public.clock_devices enable row level security;
alter table public.clock_events enable row level security;
revoke all on public.clock_devices,public.clock_events from public,anon,authenticated;
grant select on public.clock_events to authenticated;
create policy clock_events_read on public.clock_events for select to authenticated using(
 private.module_allowed(business_id,'time_clock') and (private.member_role(business_id) in ('owner','admin') or member_id in(select id from public.business_members where user_id=(select auth.uid()) and active))
);
create function public.clock_state(business uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare manager boolean; state jsonb; workers jsonb; records jsonb;
begin
 if auth.uid() is null or not private.module_allowed(business,'time_clock') then raise exception 'Permission denied'; end if;
 manager:=private.member_role(business) in ('owner','admin');
 select s.value::jsonb into state from public.business_state s where s.business_id=business and s.state_key='gest-time-clock';
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'phone',m.phone,
 'start',coalesce(w->>'start','08:00'),'end',coalesce(w->>'end','17:00'),'device',case when d.member_id is not null then 'bound' else null end)), '[]') into workers
 from public.business_members m left join public.clock_devices d on d.business_id=m.business_id and d.member_id=m.id
 left join lateral(select value as w from jsonb_array_elements(coalesce(state->'workers','[]')) where value->>'id'=m.id::text limit 1) schedule on true
 where m.business_id=business and m.active and (manager or m.user_id=auth.uid());
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'workerId',e.member_id,'type',e.type,'at',e.at,'distance',e.distance) order by e.at),'[]') into records
 from public.clock_events e join public.business_members m on m.business_id=e.business_id and m.id=e.member_id
 where e.business_id=business and (manager or m.user_id=auth.uid());
 return jsonb_build_object('workers',workers,'records',records,'place',coalesce(state->'place',jsonb_build_object('name','Estabelecimento','address','','latitude',null,'longitude',null,'radius',150)));
end $$;
create function public.bind_clock_device(business uuid, device text) returns void language plpgsql security definer set search_path='' as $$
declare member uuid; existing text;
begin
 if auth.uid() is null or not private.module_allowed(business,'time_clock') then raise exception 'Permission denied'; end if;
 if length(device)<32 or length(device)>200 then raise exception 'Identificador do navegador inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select id into member from public.business_members where business_id=business and user_id=auth.uid() and active;
 select device_hash into existing from public.clock_devices where business_id=business and member_id=member;
 if existing is not null and existing<>md5(device) then raise exception 'Outro navegador está vinculado. Solicite a liberação ao administrador.'; end if;
 insert into public.clock_devices(business_id,member_id,device_hash) values(business,member,md5(device)) on conflict do nothing;
 insert into public.audit_events(business_id,actor_id,action) values(business,auth.uid(),'clock_device_bound');
end $$;
create function public.reset_clock_device(business uuid, member uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.module_allowed(business,'time_clock') or private.member_role(business) not in ('owner','admin') then raise exception 'Permission denied'; end if;
 delete from public.clock_devices where business_id=business and member_id=member;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,auth.uid(),'clock_device_reset',member);
end $$;
create function public.mark_clock(business uuid, request_id uuid, device text, latitude double precision, longitude double precision, accuracy double precision) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member uuid; existing public.clock_events; previous public.clock_events; place jsonb; distance double precision; center_lat double precision; center_lon double precision; radius integer; kind text;
begin
 if auth.uid() is null or not private.module_allowed(business,'time_clock') then raise exception 'Permission denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(business::text,0));
 select id into member from public.business_members where business_id=business and user_id=auth.uid() and active;
 select * into existing from public.clock_events where id=request_id;
 if existing.id is not null then
  if existing.business_id<>business or existing.member_id<>member then raise exception 'Permission denied'; end if;
  return jsonb_build_object('id',existing.id,'workerId',member,'type',existing.type,'at',existing.at,'distance',existing.distance);
 end if;
 if not exists(select 1 from public.clock_devices where business_id=business and member_id=member and device_hash=md5(device)) then raise exception 'Vincule este navegador à sua conta antes de marcar o ponto.'; end if;
 select value::jsonb->'place' into place from public.business_state where business_id=business and state_key='gest-time-clock' for share;
 center_lat:=(place->>'latitude')::double precision; center_lon:=(place->>'longitude')::double precision; radius:=(place->>'radius')::integer;
 if center_lat is null or center_lon is null or abs(center_lat)>90 or abs(center_lon)>180 or radius not between 20 and 1000 then raise exception 'Local do estabelecimento ainda não configurado.'; end if;
 if latitude is null or longitude is null or accuracy is null or abs(latitude)>90 or abs(longitude)>180 or accuracy<0 or accuracy>least(radius,100) then raise exception 'Localização imprecisa. Ative o GPS e tente novamente.'; end if;
 distance:=6371000*2*asin(sqrt(least(1,power(sin(radians(latitude-center_lat)/2),2)+cos(radians(latitude))*cos(radians(center_lat))*power(sin(radians(longitude-center_lon)/2),2))));
 if distance>radius then raise exception 'Fora do raio permitido: % m. Limite: % m.',round(distance),radius; end if;
 select * into previous from public.clock_events where business_id=business and member_id=member order by at desc limit 1;
 if previous.at>now()-interval '30 seconds' then raise exception 'Aguarde 30 segundos antes de registrar outro ponto.'; end if;
 kind:=case when previous.type='entrada' then 'saída' else 'entrada' end;
 insert into public.clock_events(id,business_id,member_id,type,latitude,longitude,accuracy,distance,place)
 values(request_id,business,member,kind,latitude,longitude,accuracy,round(distance),place) returning * into existing;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,auth.uid(),'clock_'||kind,request_id);
 return jsonb_build_object('id',existing.id,'workerId',member,'type',kind,'at',existing.at,'distance',existing.distance);
end $$;
revoke all on function public.clock_state(uuid),public.bind_clock_device(uuid,text),public.reset_clock_device(uuid,uuid),public.mark_clock(uuid,uuid,text,double precision,double precision,double precision) from public,anon;
grant execute on function public.clock_state(uuid),public.bind_clock_device(uuid,text),public.reset_clock_device(uuid,uuid),public.mark_clock(uuid,uuid,text,double precision,double precision,double precision) to authenticated;
commit;
