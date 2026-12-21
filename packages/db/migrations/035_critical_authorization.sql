-- Approval artifacts are isolated from direct runtime mutation. Both
-- authorization ceremonies require the API's verified fresh TOTP proof.
create table security_approvals(
 id uuid primary key,tenant uuid not null,branch uuid not null,
 action text not null check(action in ('cost.decision','cost.reverse','supply.reverse','team.invite','team.revoke','mfa.recover')),
 resource uuid not null,payload jsonb not null,snapshot jsonb not null,
 requested_by uuid not null,requested_member uuid not null,request_token text not null check(request_token ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,
 reviewed_by uuid,reviewed_member uuid,reviewed_at timestamptz,approved boolean,
 consumed_at timestamptz,
 check(reviewed_by is null or reviewed_by<>requested_by),
 check((reviewed_by is null and reviewed_member is null and reviewed_at is null and approved is null)
 or (reviewed_by is not null and reviewed_member is not null and reviewed_at is not null and approved is not null)),
 check(consumed_at is null or approved is true),
 check(octet_length(payload::text)<16000 and octet_length(snapshot::text)<16000)
);
create index on security_approvals(tenant,branch,created_at desc);
create table security_signals(
 id uuid primary key default gen_random_uuid(),tenant uuid not null,branch uuid not null,actor uuid not null,
 kind text not null check(kind in ('stepup.denied','approval.denied','recovery.requested','recovery.approved','recovery.issued','recovery.completed')),
 at timestamptz not null default clock_timestamp()
);
create index on security_signals(tenant,branch,at desc);
do $$ declare t text; begin
 foreach t in array array['security_approvals','security_signals'] loop
  execute format('alter table %I enable row level security',t);
  execute format('alter table %I force row level security',t);
  execute format('create policy security_owner on %I to current_user using(true) with check(true)',t);
  execute format('revoke all on %I from public,syswork_runtime',t);
 end loop;
end $$;
create function security_action_role(p_action text,p_role text) returns boolean
language sql immutable as $$
 select case when p_action in ('cost.decision','cost.reverse') then p_role in ('gestor_frota','financeiro')
 when p_action='supply.reverse' then p_role in ('admin','gestor_frota')
 when p_action in ('team.invite','team.revoke','mfa.recover') then p_role='admin' else false end
$$;
create function security_actor(p_token text) returns table(actor uuid,member uuid,tenant uuid,branch uuid,role text)
language sql security definer set search_path from current as $$
 select m.actor,m.id,m.tenant,m.branch,m.role::text from sessions s join memberships m on m.id=s.member
 join accounts a on a.id=m.actor join branches b on b.id=m.branch and b.tenant=m.tenant join organizations o on o.id=m.tenant
 where s.token=p_token and s.expires_at>clock_timestamp() and s.mfa_verified_at is not null
 and a.active and m.active and b.active and o.active and eligible(o.id) and web_mfa_actor_enrolled(m.actor)
 and m.actor=nullif(current_setting('app.actor',true),'')::uuid
 and m.tenant=nullif(current_setting('app.tenant',true),'')::uuid and m.branch=nullif(current_setting('app.branch',true),'')::uuid
 for share of m,a,b,o
$$;
create function security_approval_open(p_token text,p_id uuid,p_action text,p_resource uuid,p_payload jsonb,p_snapshot jsonb)
returns boolean language plpgsql security definer set search_path from current as $$
declare a record;
begin
 select * into a from security_actor(p_token);
 if a.actor is null or not security_action_role(p_action,a.role) then return false; end if;
 insert into security_approvals(id,tenant,branch,action,resource,payload,snapshot,requested_by,requested_member,request_token,expires_at)
 values(p_id,a.tenant,a.branch,p_action,p_resource,p_payload,p_snapshot,a.actor,a.member,p_token,clock_timestamp()+interval '15 minutes');
 return true;
end $$;
create function security_approval_review(p_token text,p_id uuid,p_approve boolean)
returns boolean language plpgsql security definer set search_path from current as $$
declare a record;
begin
 select * into a from security_actor(p_token);
 if a.actor is null then return false; end if;
 update security_approvals r set reviewed_by=a.actor,reviewed_member=a.member,reviewed_at=clock_timestamp(),approved=p_approve
 where r.id=p_id and r.tenant=a.tenant and r.branch=a.branch and r.requested_by<>a.actor
 and r.reviewed_at is null and r.expires_at>clock_timestamp() and security_action_role(r.action,a.role)
 and (r.action<>'mfa.recover' or (r.snapshot->>'actor') is distinct from a.actor::text)
 and (r.action not in ('cost.decision','cost.reverse','supply.reverse') or (r.snapshot->>'author') is distinct from a.actor::text)
 and exists(select from memberships m join accounts u on u.id=m.actor
 where m.id=r.requested_member and m.active and u.active and security_action_role(r.action,m.role::text));
 return found;
end $$;
create function security_approval_consume(p_token text,p_id uuid,p_action text,p_resource uuid,p_payload jsonb,p_snapshot jsonb)
returns boolean language plpgsql security definer set search_path from current as $$
declare a record; r security_approvals%rowtype;
begin
 select * into a from security_actor(p_token);
 if a.actor is null or not security_action_role(p_action,a.role) then return false; end if;
 select * into r from security_approvals x where x.id=p_id and x.tenant=a.tenant and x.branch=a.branch
 and x.requested_by=a.actor and x.requested_member=a.member and x.request_token=p_token
 and x.action=p_action and x.resource=p_resource and x.payload=p_payload and x.snapshot=p_snapshot
 and x.approved is true and x.consumed_at is null and x.expires_at>clock_timestamp() for update;
 if not found then return false; end if;
 perform 1 from memberships m join accounts u on u.id=m.actor where m.id=r.reviewed_member and m.actor=r.reviewed_by
 and m.tenant=a.tenant and m.branch=a.branch and m.active and u.active and m.actor<>a.actor
 and security_action_role(p_action,m.role::text) and web_mfa_actor_enrolled(m.actor) for share of m,u;
 if not found then return false; end if;
 update security_approvals set consumed_at=clock_timestamp() where id=p_id;
 return true;
end $$;
create function security_approval_list(p_token text)
returns table(id uuid,action text,resource uuid,payload jsonb,snapshot jsonb,requested_by uuid,requester text,
 reviewed_by uuid,approved boolean,created_at timestamptz,expires_at timestamptz,consumed_at timestamptz,mine boolean)
language sql security definer set search_path from current as $$
 select r.id,r.action,r.resource,r.payload,r.snapshot,r.requested_by,u.name,r.reviewed_by,r.approved,
 r.created_at,r.expires_at,r.consumed_at,r.requested_by=a.actor
 from security_actor(p_token) a join security_approvals r on r.tenant=a.tenant and r.branch=a.branch
 join accounts u on u.id=r.requested_by
 where security_action_role(r.action,a.role) and r.created_at>now()-interval '7 days'
 order by r.created_at desc limit 100
$$;
-- Fixed event vocabulary, actor and scope derived from a live session.
-- Failed factor verification is logged in a fresh transaction after rollback.
create function security_signal(p_token text,p_kind text) returns boolean
language plpgsql security definer set search_path from current as $$
declare a record;
begin
 select * into a from security_actor(p_token);
 if a.actor is null then return false; end if;
 insert into security_signals(tenant,branch,actor,kind) values(a.tenant,a.branch,a.actor,p_kind);
 return true;
end $$;
create function security_signal_list(p_token text)
returns table(kind text,last_at timestamptz,occurrences bigint)
language sql security definer set search_path from current as $$
 select s.kind,max(s.at),count(*) from security_actor(p_token) a join security_signals s
 on s.tenant=a.tenant and s.branch=a.branch
 where a.role='admin' and s.at>now()-interval '24 hours' group by s.kind order by max(s.at) desc
$$;
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace where n.nspname=s and p.proname in
 ('security_action_role','security_actor','security_approval_open','security_approval_review','security_approval_consume','security_approval_list','security_signal','security_signal_list')
 loop
 execute format('alter function %I.%I(%s) set search_path to pg_catalog,%I,pg_temp',s,f.proname,f.args,s);
 execute format('revoke all on function %I.%I(%s) from public,syswork_runtime',s,f.proname,f.args);
 if f.proname not in ('security_actor','security_action_role') then
  execute format('grant execute on function %I.%I(%s) to syswork_runtime',s,f.proname,f.args);
 end if;
 end loop;
end $$;
