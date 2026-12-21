create function private.clock_accuracy_allowed(business uuid, radius integer, distance double precision, accuracy double precision)
returns boolean language sql immutable strict set search_path='' as $$
  select accuracy >= 0 and distance >= 0 and distance <= radius and (
    accuracy <= least(radius,100) or
    (business = '8ef4b6a8-a7ed-41fa-8ffc-e8ebb86b024f' and distance + accuracy <= radius)
  );
$$;
revoke all on function private.clock_accuracy_allowed(uuid,integer,double precision,double precision) from public,anon,authenticated;

create or replace function public.mark_clock(business uuid, request_id uuid, device text, latitude double precision, longitude double precision, accuracy double precision) returns jsonb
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
 if center_lat is null or center_lon is null or abs(center_lat)>90 or abs(center_lon)>180 or radius is null or radius not between 20 and 1000 then raise exception 'Local do estabelecimento ainda não configurado.'; end if;
 if latitude is null or longitude is null or accuracy is null or abs(latitude)>90 or abs(longitude)>180 or accuracy<0 then raise exception 'Localização imprecisa. Ative o GPS e tente novamente.'; end if;
 distance:=6371000*2*asin(sqrt(least(1,power(sin(radians(latitude-center_lat)/2),2)+cos(radians(latitude))*cos(radians(center_lat))*power(sin(radians(longitude-center_lon)/2),2))));
 if distance>radius then raise exception 'Fora do raio permitido: % m. Limite: % m.',round(distance),radius; end if;
 if private.clock_accuracy_allowed(business,radius,distance,accuracy) is not true then
   raise exception 'Não foi possível confirmar a localização. Tente novamente com a localização precisa ativada.';
 end if;
 select * into previous from public.clock_events where business_id=business and member_id=member order by at desc limit 1;
 if previous.at>now()-interval '30 seconds' then raise exception 'Aguarde 30 segundos antes de registrar outro ponto.'; end if;
 kind:=case when previous.type='entrada' then 'saída' else 'entrada' end;
 insert into public.clock_events(id,business_id,member_id,type,latitude,longitude,accuracy,distance,place)
 values(request_id,business,member,kind,latitude,longitude,accuracy,round(distance),place) returning * into existing;
 insert into public.audit_events(business_id,actor_id,action,record_id) values(business,auth.uid(),'clock_'||kind,request_id);
 return jsonb_build_object('id',existing.id,'workerId',member,'type',kind,'at',existing.at,'distance',existing.distance);
end $$;
