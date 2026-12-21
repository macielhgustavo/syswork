-- Account-level factor; it applies to every membership, including native logins.
-- No direct access to encrypted secrets, recovery digests or factor state by runtime.
create table account_mfa (
  actor uuid primary key references accounts(id) on delete cascade,
  version uuid not null unique,
  secret_box text not null check(length(secret_box) between 50 and 512),
  pending_session text,
  pending_until timestamptz,
  enabled_at timestamptz,
  last_step bigint not null default -1,
  recovery_digests text[] not null default '{}',
  check ((enabled_at is null and pending_session is not null and pending_until is not null and cardinality(recovery_digests)=8)
    or (enabled_at is not null and pending_session is null and pending_until is null and last_step>=0 and cardinality(recovery_digests)<=8))
);
alter table account_mfa enable row level security;
alter table account_mfa force row level security;
create policy account_mfa_owner on account_mfa to current_user using (true) with check (true);
revoke all on account_mfa from public,syswork_runtime;
alter table sessions add column mfa_verified_at timestamptz;

-- This helper is never granted to runtime. Bind setup operations to the exact
-- authenticated session; rotation/logout invalidate pending enrollments.
create function web_mfa_context(p_token text) returns uuid
language sql stable security definer set search_path from current as $$
 select m.actor from sessions s join memberships m on m.id=s.member
 join accounts u on u.id=m.actor
 where s.token=p_token and s.expires_at>now() and m.active and u.active
 and m.actor=nullif(current_setting('app.actor',true),'')::uuid
$$;
create function web_mfa_status(p_token text) returns boolean
language sql stable security definer set search_path from current as $$
 select exists(select 1 from account_mfa where actor=web_mfa_context(p_token) and enabled_at is not null)
$$;
-- Defense in depth: a legacy/password-only session is not accepted for an
-- account with an enabled factor, even if stale session deletion regresses.
create function web_mfa_session_valid(p_token text) returns boolean
language sql stable security definer set search_path from current as $$
 select exists(select 1 from sessions s join memberships m on m.id=s.member
  where s.token=p_token and s.expires_at>now()
  and (s.mfa_verified_at is not null or not exists(
    select 1 from account_mfa where actor=m.actor and enabled_at is not null)))
$$;
create function web_mfa_begin(p_token text,p_password text,p_version uuid,p_box text,p_codes text[]) returns boolean
language plpgsql security definer set search_path from current as $$
declare who uuid:=web_mfa_context(p_token);
begin
 perform 1 from accounts where id=who and active and password=p_password for share;
 if not found then return false; end if;
 if cardinality(p_codes)<>8
   or exists(select 1 from unnest(p_codes) c where c is null or c !~ '^[a-f0-9]{64}$')
   or (select count(distinct c) from unnest(p_codes) c)<>8 then return false; end if;
 insert into account_mfa(actor,version,secret_box,pending_session,pending_until,recovery_digests)
 values(who,p_version,p_box,p_token,clock_timestamp()+interval '10 minutes',p_codes)
 on conflict(actor) do update set version=excluded.version,secret_box=excluded.secret_box,
 pending_session=excluded.pending_session,pending_until=excluded.pending_until,recovery_digests=excluded.recovery_digests
 where account_mfa.enabled_at is null;
 return found;
end $$;
create function web_mfa_pending(p_token text) returns table(version uuid,secret_box text)
language sql security definer set search_path from current as $$
 select f.version,f.secret_box from account_mfa f where f.actor=web_mfa_context(p_token)
 and f.enabled_at is null and f.pending_session=p_token and f.pending_until>clock_timestamp()
$$;
create function web_mfa_enable(p_token text,p_version uuid,p_step bigint) returns boolean
language plpgsql security definer set search_path from current as $$
declare who uuid:=web_mfa_context(p_token);
begin
 -- Serialize activation with password login and recovery. Recheck the session
 -- after obtaining the account lock, before enabling the factor.
 perform 1 from accounts where id=who and active for update;
 if not found or web_mfa_context(p_token) is distinct from who then return false; end if;
 if p_step is null or p_step<0 then return false; end if;
 update account_mfa set enabled_at=clock_timestamp(),pending_session=null,pending_until=null,
 last_step=p_step where actor=who and version=p_version
 and enabled_at is null and pending_session=p_token and pending_until>clock_timestamp();
 if not found then return false; end if;
 delete from sessions using memberships m where member=m.id and m.actor=who;
 return true;
end $$;
create function web_mfa_record(p_actor uuid,p_password text)
returns table(version uuid,secret_box text)
language sql security definer set search_path from current as $$
 select f.version,f.secret_box from account_mfa f join accounts a on a.id=f.actor
 where f.actor=p_actor and a.active and a.password=p_password and f.enabled_at is not null
$$;
create function web_mfa_use(p_actor uuid,p_password text,p_version uuid,p_step bigint,p_recovery text)
returns boolean language plpgsql security definer set search_path from current as $$
begin
 perform 1 from accounts where id=p_actor and active and password=p_password for share;
 if not found then return false; end if;
 if p_step is not null and p_recovery is null then
  update account_mfa set last_step=p_step where actor=p_actor and version=p_version
  and enabled_at is not null and last_step<p_step;
 elsif p_step is null and p_recovery is not null then
  update account_mfa set recovery_digests=array_remove(recovery_digests,p_recovery)
    where actor=p_actor and version=p_version and enabled_at is not null
    and p_recovery=any(recovery_digests);
 else return false;
 end if;
 return found;
end $$;

-- Keep the guarantees of the previous privilege migration for every new routine.
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname=s and p.proname like 'web_mfa_%' and p.prosecdef
 loop
  execute format('alter function %I.%I(%s) set search_path to pg_catalog, %I, pg_temp',s,f.proname,f.args,s);
  execute format('revoke all on function %I.%I(%s) from public,syswork_runtime',s,f.proname,f.args);
 end loop;
end $$;
grant execute on function web_mfa_status(text),web_mfa_session_valid(text),web_mfa_begin(text,text,uuid,text,text[]),
 web_mfa_pending(text),web_mfa_enable(text,uuid,bigint),
 web_mfa_record(uuid,text),web_mfa_use(uuid,text,uuid,bigint,text) to syswork_identity;
