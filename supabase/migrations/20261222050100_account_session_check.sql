create or replace function public.own_options(business uuid, new_photo text default null, subscribe boolean default null, tz text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); manager boolean:=private.assistant_manager(business); prefs private.account_options;
begin
 if not exists(select from auth.sessions where user_id=uid and id=(auth.jwt()->>'session_id')::uuid and (not_after is null or not_after>now())) then raise exception 'Sessão encerrada' using errcode='P4010'; end if;
 if uid is null or private.member_role(business) is null then raise exception 'Acesso negado'; end if;
 if subscribe is not null and not manager then raise exception 'Acesso negado'; end if;
 if subscribe is not null or new_photo is not null then
   insert into private.account_options(business_id,user_id,photo,weekly,zone)
   values(business,uid,nullif(new_photo,''),coalesce(subscribe,false),
     coalesce((select timezone from public.assistant_config where business_id=business),
     (select name from pg_catalog.pg_timezone_names where name=tz),'America/Sao_Paulo'))
   on conflict(business_id,user_id) do update set
    photo=case when new_photo is null then account_options.photo else excluded.photo end,
    weekly=coalesce(subscribe,account_options.weekly),
    zone=case when subscribe is true then excluded.zone else account_options.zone end;
 end if;
 select * into prefs from private.account_options where business_id=business and user_id=uid;
 return jsonb_build_object('photo',prefs.photo,'weekly',manager and coalesce(prefs.weekly,false),'zone',prefs.zone);
end $$;


