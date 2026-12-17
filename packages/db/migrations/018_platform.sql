-- A identidade interna nunca é uma membership.
create table platform_users(id uuid primary key default gen_random_uuid(), email text unique not null, password text not null, active boolean not null default true);
create table platform_codes(id uuid primary key default gen_random_uuid(), owner_id uuid not null references platform_users, digest text not null unique, used_at timestamptz);
create table platform_sessions(id uuid primary key default gen_random_uuid(), owner_id uuid not null references platform_users, digest text unique not null, expires_at timestamptz not null);
grant select on platform_users,platform_codes to syswork_runtime;
grant update(used_at) on platform_codes to syswork_runtime;
grant select,insert,delete on platform_sessions to syswork_runtime;
create table platform_plans(id uuid primary key default gen_random_uuid(),name text not null,version integer not null,capacity int not null check(capacity>0),monthly_cents integer check(monthly_cents>=0),trial_days int not null check(trial_days between 0 and 90), intelligence boolean not null,unique(name,version));
create table subscriptions(id uuid primary key default gen_random_uuid(),tenant uuid unique not null references organizations,plan uuid not null references platform_plans,status text not null check(status in ('avaliacao','ativa','suspensa','encerrada')),trial_end timestamptz,revision int not null default 1,check(status<>'avaliacao' or trial_end is not null));
create table platform_events(id uuid primary key, owner_id uuid not null references platform_users,tenant uuid references organizations,kind text not null,detail jsonb not null, fingerprint text not null, result jsonb not null,at timestamptz not null default clock_timestamp());
create index platform_recent on platform_events(at desc,id desc);
create table support_grants(id uuid primary key default gen_random_uuid(),tenant uuid not null,branch uuid not null,actor uuid not null,reason text not null,expires_at timestamptz not null,revoked_at timestamptz,foreign key(tenant,branch,actor) references memberships(tenant,branch,actor));
create table catalog_requests(id uuid primary key default gen_random_uuid(),tenant uuid not null references organizations, kind text not null check(kind in ('brands','models','sizes','retreaders')),name text not null,brand uuid,state text not null default 'pendente' check(state in ('pendente','aprovado','recusado')),at timestamptz not null default now());
create unique index catalog_waiting on catalog_requests(tenant,kind,lower(name),coalesce(brand::text,'')) where state='pendente';
alter table sessions add column id uuid not null unique default gen_random_uuid(),add column device text not null default 'Sessão anterior', add column issued timestamptz not null default now();
create table recovery_keys(id uuid primary key default gen_random_uuid(),actor uuid unique not null references accounts,digest text unique not null,expires_at timestamptz not null);
grant select,insert,delete,update on recovery_keys to syswork_runtime;
grant update(password) on accounts to syswork_runtime;
grant update(active) on organizations,branches to syswork_runtime;
grant select,insert on platform_events,platform_plans,subscriptions,support_grants,catalog_requests to syswork_runtime;
grant update(plan,status,revision) on subscriptions to syswork_runtime;
grant update(revoked_at) on support_grants to syswork_runtime;
grant update(state) on catalog_requests to syswork_runtime;

create function internal_session() returns boolean language sql stable as $$
 select exists(select from platform_sessions s join platform_users u on u.id=s.owner_id and u.active where s.digest=nullif(current_setting('app.platform',true),'') and s.expires_at>now())
$$;
alter table platform_events enable row level security;
alter table platform_events force row level security;
create policy internal on platform_events using(internal_session());
alter table platform_plans enable row level security;
alter table platform_plans force row level security;
create policy internal on platform_plans using(internal_session());
create policy commercial_read on platform_plans for select using(true);
alter table subscriptions enable row level security;
alter table subscriptions force row level security;
create policy internal on subscriptions using(internal_session());
create policy commercial_read on subscriptions for select using(true);
alter table support_grants enable row level security;
alter table support_grants force row level security;
create policy support_read on support_grants for select using(internal_session() or op_role(tenant,branch)='admin');
create policy support_add on support_grants for insert with check(op_role(tenant,branch)='admin' and actor=current_setting('app.actor')::uuid);
create policy support_end on support_grants for update using(op_role(tenant,branch)='admin');
alter table catalog_requests enable row level security;
alter table catalog_requests force row level security;
create policy review on catalog_requests using(internal_session());
create policy suggestions on catalog_requests for insert with check(tenant=current_setting('app.tenant')::uuid);
create policy own_requests on catalog_requests for select using(tenant=nullif(current_setting('app.tenant',true),'')::uuid);

create function eligible(org uuid) returns boolean language sql stable as $$
 select not exists(select from subscriptions where tenant=org and not(status='ativa' or (status='avaliacao' and trial_end>now())))
$$;
-- O contador não expõe placa, custos ou registros individuais entre filiais.
create table fleet_usage(id uuid primary key references organizations,total int not null check(total>=0));
alter table vehicles no force row level security;
insert into fleet_usage select tenant,count(*) from vehicles where active and ownership='propria' group by tenant;
alter table vehicles force row level security;
grant select on fleet_usage to syswork_runtime;
create function count_active_fleet() returns trigger language plpgsql security definer set search_path from current as $$
declare delta int:=0; org uuid; used int; ceiling int;
begin
 if tg_op<>'INSERT' and old.active and old.ownership='propria' then delta:=delta-1; end if;
 if tg_op<>'DELETE' and new.active and new.ownership='propria' then delta:=delta+1; end if;
 if tg_op='UPDATE' and old.tenant<>new.tenant then raise exception 'tenant' using errcode='23514'; end if;
 if delta=0 then return null; end if;
 org:=coalesce(new.tenant,old.tenant);
 perform pg_advisory_xact_lock(hashtextextended(org::text,51));
 insert into fleet_usage(id,total) values(org,0) on conflict do nothing;
 update fleet_usage set total=total+delta where id=org returning total into used;
 select p.capacity into ceiling from subscriptions s join platform_plans p on p.id=s.plan where s.tenant=org;
 if delta>0 and (used>ceiling or not eligible(org)) then raise exception 'quota' using errcode='P0051'; end if;
 return null;
end $$;
revoke all on function count_active_fleet() from public;
create trigger enforce_capacity after insert or delete or update of active,ownership,tenant on vehicles for each row execute function count_active_fleet();
