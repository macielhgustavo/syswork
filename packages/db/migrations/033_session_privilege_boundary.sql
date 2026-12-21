-- Runtime cannot mint, modify, or delete arbitrary session rows directly.
-- Authentication cryptography remains at the trusted API boundary.
create function security_session_issue(p_member uuid,p_token text,p_native boolean,p_device text,p_mfa boolean)
returns table(expires_at timestamptz) language sql security definer set search_path from current as $$
 insert into sessions(token,member,expires_at,device,mfa_verified_at)
 select p_token,m.id,now()+case when p_native then interval '5 hours' else interval '8 hours' end,
 left(p_device,140),case when p_mfa then now() end
 from memberships m join accounts a on a.id=m.actor join branches b on b.id=m.branch and b.tenant=m.tenant
 join organizations o on o.id=m.tenant
 where m.id=p_member and m.active and a.active and b.active and o.active and eligible(o.id)
 and p_token ~ '^[a-f0-9]{64}$' and (p_mfa or not web_mfa_actor_enrolled(m.actor))
 returning sessions.expires_at
$$;
create function security_session_rotate(p_old text,p_new text,p_member uuid,p_native boolean)
returns table(expires_at timestamptz) language sql security definer set search_path from current as $$
 update sessions s set token=p_new,member=target.id,expires_at=case when p_native
 then least(now()+interval '5 hours',s.issued+interval '8 hours')
 else least(s.expires_at,s.issued+interval '8 hours') end
 from memberships source,memberships target,accounts a,branches b,organizations o
 where s.token=p_old and s.member=source.id and source.actor=target.actor and target.id=p_member
 and a.id=target.actor and b.id=target.branch and b.tenant=target.tenant and o.id=target.tenant
 and source.active and target.active and a.active and b.active and o.active and eligible(o.id)
 and s.expires_at>clock_timestamp() and s.issued+interval '8 hours'>clock_timestamp()
 and web_mfa_session_valid(p_old) and p_new ~ '^[a-f0-9]{64}$'
 returning s.expires_at
$$;
create function security_session_end(p_token text) returns void language sql security definer set search_path from current as $$
 delete from sessions where token=p_token
$$;
create function security_session_revoke_member(p_token text,p_member uuid) returns boolean
language plpgsql security definer set search_path from current as $$
begin
 if not exists(select 1 from sessions s join memberships m on m.id=s.member join memberships target
 on target.id=p_member and target.tenant=m.tenant and target.branch=m.branch
 where s.token=p_token and s.expires_at>now() and m.active and m.role='admin' and m.id<>target.id
 and not target.active and web_mfa_session_valid(p_token)) then return false; end if;
 delete from sessions where member=p_member;
 return true;
end $$;
create function security_session_revoke_device(p_token text,p_id uuid) returns boolean
language plpgsql security definer set search_path from current as $$
begin
 delete from sessions s using memberships m where s.member=m.id and m.actor=web_mfa_context(p_token)
 and s.id=p_id and s.token<>p_token and web_mfa_session_valid(p_token);
 return found;
end $$;
create function security_session_close_org(p_tenant uuid,p_branch uuid) returns void
language plpgsql security definer set search_path from current as $$
begin
 if not exists(select from console_owner(nullif(current_setting('app.platform',true),'')))
 then raise exception 'console required' using errcode='42501'; end if;
 delete from sessions s using memberships m,organizations o,branches b
 where s.member=m.id and o.id=m.tenant and b.id=m.branch and m.tenant=p_tenant
 and ((p_branch is null and not o.active) or (m.branch=p_branch and not b.active));
end $$;
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace where n.nspname=s and p.proname like 'security_session_%'
 loop
 execute format('alter function %I.%I(%s) set search_path to pg_catalog,%I,pg_temp',s,f.proname,f.args,s);
 execute format('revoke all on function %I.%I(%s) from public,syswork_runtime',s,f.proname,f.args);
 execute format('grant execute on function %I.%I(%s) to syswork_runtime',s,f.proname,f.args);
 end loop;
end $$;
revoke insert,update,delete on sessions from syswork_runtime;
