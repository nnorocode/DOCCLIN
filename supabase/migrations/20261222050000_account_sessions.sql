create table private.account_options (
 business_id uuid references public.businesses on delete cascade,
 user_id uuid references auth.users on delete cascade,
 photo text check(photo is null or (length(photo)<100000 and photo ~ '^data:image/jpeg;base64,[a-zA-Z0-9+/]+=*$')),
 weekly boolean not null default false,
 zone text not null default 'America/Sao_Paulo',
 primary key(business_id,user_id)
);
alter table private.account_options enable row level security;

create function public.own_options(business uuid, new_photo text default null, subscribe boolean default null, tz text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); manager boolean:=private.assistant_manager(business); prefs private.account_options;
begin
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

create function private.reset_weekly_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.active or new.role not in ('admin','owner') then
   update private.account_options set weekly=false where user_id=new.user_id and business_id=new.business_id and weekly;
 end if;
 return new;
end $$;
create trigger reset_weekly_member after update of active,role on public.business_members
 for each row execute function private.reset_weekly_member();

create function public.my_sessions(target uuid default null, close_others boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); current_id uuid:=(auth.jwt()->>'session_id')::uuid;
begin
 if uid is null or current_id is null or not exists(select from auth.sessions where user_id=uid and id=current_id and (not_after is null or not_after>now())) then raise exception 'Sessão encerrada' using errcode='P4010'; end if;
 if target=current_id then raise exception 'Use Sair neste dispositivo.'; end if;
 if close_others or target is not null then
   delete from auth.sessions where user_id=uid and id<>current_id and (close_others or id=target);
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'current',id=current_id,
 'agent',left(user_agent,300),'seen',coalesce(refreshed_at,updated_at,created_at)) order by (id=current_id) desc,updated_at desc)
 from auth.sessions where user_id=uid and (not_after is null or not_after>now())), '[]'::jsonb);
end $$;
revoke all on function public.my_sessions(uuid,boolean),public.own_options(uuid,text,boolean,text) from public,anon;
grant execute on function public.my_sessions(uuid,boolean),public.own_options(uuid,text,boolean,text) to authenticated;
