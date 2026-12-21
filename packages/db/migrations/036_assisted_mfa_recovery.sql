-- Explicitly assisted, password-still-known recovery. No account/session is
-- issued until the target proves control of a newly enrolled authenticator.
-- Two other MFA-enrolled admins from the *same* branch must authorize it.
create table security_recovery_grants(
 actor uuid primary key references accounts(id) on delete cascade,
 approval uuid not null unique references security_approvals(id),
 digest text not null unique check(digest ~ '^[a-f0-9]{64}$'),
 password_version text not null,old_factor uuid not null,expires_at timestamptz not null,
 pending_version uuid,pending_box text,recovery_digests text[],
 check((pending_version is null and pending_box is null and recovery_digests is null) or
 (pending_version is not null and pending_box is not null and cardinality(recovery_digests)=8))
);
alter table security_recovery_grants enable row level security;
alter table security_recovery_grants force row level security;
create policy recovery_owner on security_recovery_grants to current_user using(true) with check(true);
revoke all on security_recovery_grants from public,syswork_runtime;

create function security_recovery_target(p_token text,p_member uuid)
returns table(actor uuid,name text) language sql security definer set search_path from current as $$
 select m.actor,u.name from security_actor(p_token) a join memberships m on m.id=p_member and m.tenant=a.tenant and m.branch=a.branch
 join accounts u on u.id=m.actor
 where a.role='admin' and m.active and u.active and m.actor<>a.actor and web_mfa_actor_enrolled(m.actor)
 and not exists(select from memberships other where other.actor=m.actor and other.active
 and (other.tenant<>m.tenant or other.branch<>m.branch))
$$;
-- Check all parties are still separate and authorized at claim and commit.
create function security_recovery_authority(p_approval uuid,p_actor uuid) returns boolean
language sql security definer set search_path from current as $$
 select exists(select from security_approvals r
 join memberships target on target.id=r.resource and target.actor=p_actor
 join memberships maker on maker.id=r.requested_member and maker.actor=r.requested_by
 join memberships reviewer on reviewer.id=r.reviewed_member and reviewer.actor=r.reviewed_by
 join accounts u on u.id=p_actor join organizations o on o.id=r.tenant join branches b on b.id=r.branch and b.tenant=r.tenant
 where r.id=p_approval and r.action='mfa.recover' and r.approved and r.consumed_at is not null
 and target.active and u.active and o.active and b.active and eligible(r.tenant)
 and target.tenant=r.tenant and target.branch=r.branch and maker.tenant=r.tenant and maker.branch=r.branch
 and reviewer.tenant=r.tenant and reviewer.branch=r.branch and maker.active and reviewer.active
 and maker.role='admin' and reviewer.role='admin' and maker.actor<>p_actor and reviewer.actor<>p_actor and maker.actor<>reviewer.actor
 and web_mfa_actor_enrolled(maker.actor) and web_mfa_actor_enrolled(reviewer.actor)
 and not exists(select from memberships other where other.actor=p_actor and other.active
 and (other.tenant<>r.tenant or other.branch<>r.branch)))
$$;
create function security_recovery_issue(p_token text,p_id uuid,p_member uuid,p_payload jsonb,p_snapshot jsonb,p_digest text)
returns boolean language plpgsql security definer set search_path from current as $$
declare who uuid; old_version uuid; version_hash text;
begin
 select t.actor into who from security_recovery_target(p_token,p_member) t;
 if who is null or p_snapshot->>'actor' is distinct from who::text then return false; end if;
 if not security_approval_consume(p_token,p_id,'mfa.recover',p_member,p_payload,p_snapshot) then return false; end if;
 if not security_recovery_authority(p_id,who) then return false; end if;
 select f.version,encode(sha256(convert_to(u.password,'UTF8')),'hex') into old_version,version_hash
 from account_mfa f join accounts u on u.id=f.actor where f.actor=who and f.enabled_at is not null for share of u;
 if not found then return false; end if;
 insert into security_recovery_grants(actor,approval,digest,password_version,old_factor,expires_at)
 values(who,p_id,p_digest,version_hash,old_version,clock_timestamp()+interval '10 minutes')
 on conflict(actor) do update set approval=excluded.approval,digest=excluded.digest,password_version=excluded.password_version,
 old_factor=excluded.old_factor,expires_at=excluded.expires_at,pending_version=null,pending_box=null,recovery_digests=null;
 return true;
end $$;
create function security_recovery_begin(p_digest text,p_actor uuid,p_hash text,p_version uuid,p_box text,p_codes text[])
returns boolean language plpgsql security definer set search_path from current as $$
begin
 perform 1 from accounts where id=p_actor and active and password=p_hash for share;
 if not found or cardinality(p_codes)<>8 or exists(select from unnest(p_codes) c where c is null or c !~ '^[a-f0-9]{64}$')
 or (select count(distinct c) from unnest(p_codes) c)<>8 then return false; end if;
 update security_recovery_grants g set pending_version=p_version,pending_box=p_box,recovery_digests=p_codes
 where g.actor=p_actor and g.digest=p_digest and g.expires_at>clock_timestamp()
 and g.password_version=encode(sha256(convert_to(p_hash,'UTF8')),'hex')
 and exists(select from account_mfa f where f.actor=p_actor and f.version=g.old_factor and f.enabled_at is not null)
 and security_recovery_authority(g.approval,p_actor);
 return found;
end $$;
create function security_recovery_pending(p_digest text,p_actor uuid,p_hash text)
returns table(version uuid,secret_box text) language sql security definer set search_path from current as $$
 select g.pending_version,g.pending_box from security_recovery_grants g join accounts u on u.id=g.actor
 join account_mfa f on f.actor=g.actor and f.version=g.old_factor
 where g.actor=p_actor and g.digest=p_digest and g.expires_at>clock_timestamp() and g.pending_version is not null
 and u.active and u.password=p_hash and g.password_version=encode(sha256(convert_to(p_hash,'UTF8')),'hex')
 and security_recovery_authority(g.approval,p_actor)
$$;
create function security_recovery_finish(p_digest text,p_actor uuid,p_hash text,p_version uuid,p_step bigint,p_correlation uuid)
returns boolean language plpgsql security definer set search_path from current as $$
declare g security_recovery_grants%rowtype; r security_approvals%rowtype;
begin
 perform 1 from accounts where id=p_actor and active and password=p_hash for update;
 if not found or p_step is null or p_step<0 then return false; end if;
 select * into g from security_recovery_grants x where x.actor=p_actor and x.digest=p_digest
 and x.expires_at>clock_timestamp() and x.pending_version=p_version
 and x.password_version=encode(sha256(convert_to(p_hash,'UTF8')),'hex') for update;
 if not found then return false; end if;
 select * into r from security_approvals where id=g.approval;
 -- Lock authorizers and target memberships against concurrent revocation.
 perform 1 from memberships where actor=p_actor or id in (r.resource,r.requested_member,r.reviewed_member) order by id for share;
 if not security_recovery_authority(g.approval,p_actor) then return false; end if;
 update account_mfa set version=p_version,secret_box=g.pending_box,pending_session=null,pending_until=null,
 enabled_at=clock_timestamp(),last_step=p_step,recovery_digests=g.recovery_digests
 where actor=p_actor and version=g.old_factor and enabled_at is not null;
 if not found then return false; end if;
 delete from sessions using memberships m where member=m.id and m.actor=p_actor;
 delete from account_passkeys where actor=p_actor;
 delete from passkey_challenges where actor=p_actor;
 delete from recovery_keys where actor=p_actor;
 delete from security_recovery_grants where actor=p_actor;
 insert into audit(tenant,branch,actor,action,resource,correlation,detail)
 values(r.tenant,r.branch,p_actor,'mfa.recuperacao.concluida',p_actor,p_correlation,jsonb_build_object('approval',r.id));
 insert into security_signals(tenant,branch,actor,kind) values(r.tenant,r.branch,p_actor,'recovery.completed');
 return true;
end $$;
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace where n.nspname=s and p.proname like 'security_recovery_%'
 loop
 execute format('alter function %I.%I(%s) set search_path to pg_catalog,%I,pg_temp',s,f.proname,f.args,s);
 execute format('revoke all on function %I.%I(%s) from public,syswork_runtime',s,f.proname,f.args);
 if f.proname<>'security_recovery_authority' then
  execute format('grant execute on function %I.%I(%s) to syswork_runtime',s,f.proname,f.args);
 end if;
 end loop;
end $$;
