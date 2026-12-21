-- Transações de identidade não recebem acesso à frota, ao financeiro nem ao console.
do $$ begin
 execute format('grant usage on schema %I to syswork_identity',current_schema());
end $$;
revoke all on sessions from syswork_runtime;
revoke insert on accounts from syswork_runtime;
grant select,insert,update,delete on sessions to syswork_identity;
grant select(id),insert on accounts to syswork_identity;
grant select,insert on memberships to syswork_identity;
grant select,update(redeemed_at) on invitations to syswork_identity;
grant insert on audit to syswork_identity;
grant select(timezone) on policies to syswork_identity;
revoke execute on function web_login_record(text),web_actor_record(),web_issue_key(text,text),
 web_recovery_actor(text),web_recover(uuid,text,text),console_login_record(text),
 console_start(uuid,text,text,text,text),console_end(text) from syswork_runtime;
grant execute on function web_login_record(text),web_actor_record(),web_issue_key(text,text),
 web_recovery_actor(text),web_recover(uuid,text,text),console_login_record(text),
 console_start(uuid,text,text,text,text),console_end(text) to syswork_identity;

-- FOR SHARE exige UPDATE; expor apenas as consultas que obtêm a trava.
create function identity_member(who uuid,selected uuid default null)
returns table(id uuid,actor uuid,tenant uuid,branch uuid)
language sql security definer set search_path from current as $$
 select m.id,m.actor,m.tenant,m.branch from memberships m
 join organizations o on o.id=m.tenant join branches b on b.id=m.branch and b.tenant=m.tenant
 where m.actor=who and (selected is null or m.id=selected)
 and m.active and o.active and eligible(o.id) and b.active
 order by m.id limit 1 for share of m,o,b
$$;
create function identity_unit(org uuid,unit_id uuid) returns boolean
language sql security definer set search_path from current as $$
 select true from branches b join organizations o on o.id=b.tenant
 where b.tenant=org and b.id=unit_id and o.active and b.active and eligible(o.id)
 for share of b,o
$$;
create function session_context(p_token text) returns table(
 member uuid,tenant uuid,branch uuid,actor uuid,role text,name text,org text,unit text,
 timezone text,segment text,expires_at timestamptz)
language sql security definer set search_path from current as $$
 select m.id,m.tenant,m.branch,m.actor,m.role::text,u.name,o.name,b.name,o.timezone,o.segment::text,
 least(s.expires_at,(select sub.trial_end from subscriptions sub where sub.tenant=o.id and sub.status='avaliacao'))
 from sessions s join memberships m on m.id=s.member join accounts u on u.id=m.actor
 join branches b on b.id=m.branch and b.tenant=m.tenant join organizations o on o.id=m.tenant
 where s.token=p_token and s.expires_at>now() and m.active and u.active and b.active
 and o.active and eligible(o.id) for share of m,o,b
$$;
revoke all on function identity_member(uuid,uuid),identity_unit(uuid,uuid),session_context(text) from public;
grant execute on function identity_member(uuid,uuid),identity_unit(uuid,uuid),session_context(text) to syswork_identity;
grant execute on function session_context(text) to syswork_runtime;

-- Revogação faz parte do mesmo commit que desativa o vínculo, filial ou empresa.
create function invalidate_disabled_sessions() returns trigger
language plpgsql security definer set search_path from current as $$
begin
 if tg_table_name='memberships' then
   delete from sessions where member=new.id;
 elsif tg_table_name='branches' then
   delete from sessions s using memberships m where s.member=m.id and m.branch=new.id;
 else
   delete from sessions s using memberships m where s.member=m.id and m.tenant=new.id;
 end if;
 return new;
end $$;
revoke all on function invalidate_disabled_sessions() from public;
create trigger end_sessions after update of active on memberships for each row
 when(not new.active) execute function invalidate_disabled_sessions();
create trigger end_sessions after update of active on branches for each row
 when(not new.active) execute function invalidate_disabled_sessions();
create trigger end_sessions after update of active on organizations for each row
 when(not new.active) execute function invalidate_disabled_sessions();
