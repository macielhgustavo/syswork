-- Bounded, pseudonymous admission counters. Neither application runtime nor
-- monitor may read/write individual slots. Only the two reviewed entrypoints
-- are exposed; the database, not the caller, decides capacity and refill.
do $$ declare r text; begin
 foreach r in array array['syswork_perimeter','syswork_perimeter_monitor'] loop
  if not exists(select from pg_roles where rolname=r) then
   execute format('create role %I nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls',r);
  end if;
  if exists(select from pg_roles p where p.rolname=r and
    (p.rolinherit or p.rolsuper or p.rolbypassrls or p.rolcreaterole or p.rolcreatedb or p.rolreplication or
      exists(select from pg_auth_members m where m.member=p.oid))) then
   raise exception 'unsafe perimeter role %',r;
  end if;
  execute format('grant usage on schema %I to %I',current_schema(),r);
 end loop;
end $$;
create table perimeter_slots(
 kind text not null check(kind in ('ip_all','ip_auth','ip_heavy','ip_write','global','actor_all','actor_heavy','tenant_all','tenant_heavy','console')),
 slot int not null check(slot>=0 and slot<65536 and (kind<>'global' or slot<64)),
 credit bigint not null check(credit>=0 and credit<=2000000),
 touched bigint not null check(touched>=0),
 accepted bigint not null default 0 check(accepted>=0),
 rejected bigint not null default 0 check(rejected>=0),
 primary key(kind,slot)
);
alter table perimeter_slots enable row level security;
alter table perimeter_slots force row level security;
create policy perimeter_owner on perimeter_slots to current_user using(true) with check(true);

-- Integer milli-tokens. Clock rollback never mints credit, and all updates
-- serialize by exactly one bounded slot in a consistent order.
create function perimeter_take(p_kind text,p_slot int)
returns int language plpgsql set search_path from current as $$
declare
 cap bigint; refill bigint; now_ms bigint; r perimeter_slots%rowtype;
 available bigint; retry int;
begin
 case p_kind
 when 'ip_all' then cap:=240000; refill:=4;
 when 'ip_auth' then cap:=40000; refill:=1;
 when 'ip_heavy' then cap:=30000; refill:=1;
 when 'ip_write' then cap:=100000; refill:=2;
 when 'global' then cap:=1000000; refill:=20;
 when 'actor_all' then cap:=180000; refill:=4;
 when 'actor_heavy' then cap:=30000; refill:=1;
 when 'tenant_all' then cap:=600000; refill:=20;
 when 'tenant_heavy' then cap:=80000; refill:=2;
 when 'console' then cap:=120000; refill:=2;
 else raise exception 'invalid admission category' using errcode='22023';
 end case;
 if p_slot is null or p_slot<0 or p_slot>=65536 or (p_kind='global' and p_slot>=64) then
   raise exception 'invalid admission slot' using errcode='22023';
 end if;
 now_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 insert into perimeter_slots(kind,slot,credit,touched) values(p_kind,p_slot,cap,now_ms)
  on conflict(kind,slot) do nothing;
 select * into strict r from perimeter_slots where kind=p_kind and slot=p_slot for update;
 now_ms:=greatest(r.touched,floor(extract(epoch from clock_timestamp())*1000)::bigint);
 available:=least(cap,r.credit+least(3600000,now_ms-r.touched)*refill);
 if available>=1000 then
  update perimeter_slots set credit=available-1000,touched=now_ms,
   accepted=case when accepted<9223372036854775807 then accepted+1 else accepted end
   where kind=p_kind and slot=p_slot;
  return 0;
 end if;
 update perimeter_slots set credit=available,touched=now_ms,
  rejected=case when rejected<9223372036854775807 then rejected+1 else rejected end
  where kind=p_kind and slot=p_slot;
 retry:=ceil((1000-available)::numeric/refill/1000)::int;
 -- Include time until the stored clock catches up after a rollback.
 return greatest(1,least(60,retry+ceil(greatest(0,now_ms-floor(extract(epoch from clock_timestamp())*1000)::bigint)/1000.0)))::int;
end $$;

create function perimeter_admit(p_stage text,p_class text,p_first int,p_second int)
returns int language plpgsql security definer set search_path from current as $$
declare retry int;
begin
 if p_class is null or p_class not in ('read','write','auth','heavy') or
    p_first is null or p_first<0 or p_first>=65536 or p_second is null or p_second<0 or p_second>=65536 then
  raise exception 'invalid admission parameters' using errcode='22023';
 end if;
 if p_stage='edge' then
  if p_second>=64 then raise exception 'invalid shard' using errcode='22023'; end if;
  retry:=perimeter_take('ip_all',p_first); if retry>0 then return retry; end if;
  if p_class<>'read' then
   retry:=perimeter_take('ip_'||p_class,p_first); if retry>0 then return retry; end if;
  end if;
  return perimeter_take('global',p_second);
 elsif p_stage='actor' then
  retry:=perimeter_take('actor_all',p_first); if retry>0 then return retry; end if;
  if p_class='heavy' then
   retry:=perimeter_take('actor_heavy',p_first); if retry>0 then return retry; end if;
  end if;
  retry:=perimeter_take('tenant_all',p_second); if retry>0 then return retry; end if;
  if p_class='heavy' then return perimeter_take('tenant_heavy',p_second); end if;
  return 0;
 elsif p_stage='console' then
  if p_second<>0 then raise exception 'invalid console scope' using errcode='22023'; end if;
  return perimeter_take('console',p_first);
 end if;
 raise exception 'invalid admission stage' using errcode='22023';
end $$;

-- Read-only independent aggregate; never export slots, identities or tokens.
create function perimeter_snapshot()
returns table(kind text,accepted text,rejected text,slots int,observed_at timestamptz)
language sql security definer set search_path from current as $$
 with kinds(k) as (values('ip_all'),('ip_auth'),('ip_heavy'),('ip_write'),('global'),('actor_all'),('actor_heavy'),('tenant_all'),('tenant_heavy'),('console'))
 select k,coalesce(sum(s.accepted),0)::text,coalesce(sum(s.rejected),0)::text,count(s.slot)::int,statement_timestamp()
 from kinds left join perimeter_slots s on s.kind=k group by k order by k
$$;
do $$ declare s text:=current_schema(); f record; begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname=s and p.proname in ('perimeter_take','perimeter_admit','perimeter_snapshot') loop
  execute format('alter function %I.%I(%s) set search_path to pg_catalog, %I, pg_temp',s,f.proname,f.args,s);
  execute format('revoke all on function %I.%I(%s) from public,syswork_runtime,syswork_operation,syswork_identity,syswork_console,syswork_worker,syswork_lead,syswork_perimeter,syswork_perimeter_monitor',s,f.proname,f.args);
 end loop;
end $$;
grant execute on function perimeter_admit(text,text,int,int) to syswork_perimeter;
grant execute on function perimeter_snapshot() to syswork_perimeter_monitor;
