-- A API verifica bcrypt; o banco restringe a leitura ao identificador consultado.
create function web_login_record(p_email text)
returns table(id uuid,password text,active boolean)
language sql security definer set search_path from current as $$
 select a.id,a.password,a.active from accounts a where a.email=p_email for share
$$;
create function web_actor_record() returns table(password text)
language sql security definer set search_path from current as $$
 select a.password from accounts a where a.active
 and a.id=nullif(current_setting('app.actor',true),'')::uuid for share
$$;
create function web_issue_key(p_password text,p_digest text) returns boolean
language plpgsql security definer set search_path from current as $$
declare
 who uuid:=nullif(current_setting('app.actor',true),'')::uuid;
begin
 perform from accounts where id=who and active and password=p_password for share;
 if not found then return false; end if;
 insert into recovery_keys(actor,digest,expires_at) values(who,p_digest,now()+interval '90 days')
 on conflict(actor) do update set digest=excluded.digest,expires_at=excluded.expires_at;
 return true;
end $$;
create function web_recovery_actor(p_digest text) returns table(actor uuid)
language sql security definer set search_path from current as $$
 select u.id from accounts u join recovery_keys k on k.actor=u.id
 where u.active and k.digest=p_digest and k.expires_at>clock_timestamp() for update of u
$$;
create function web_recover(p_actor uuid,p_digest text,p_password text) returns boolean
language plpgsql security definer set search_path from current as $$
begin
 perform from accounts where id=p_actor and active for update;
 if not found then return false; end if;
 delete from recovery_keys where actor=p_actor and digest=p_digest and expires_at>clock_timestamp();
 if not found then return false; end if;
 update accounts set password=p_password where id=p_actor;
 delete from sessions using memberships m where member=m.id and m.actor=p_actor;
 return true;
end $$;
revoke all on function web_login_record(text),web_actor_record(),web_issue_key(text,text),
 web_recovery_actor(text),web_recover(uuid,text,text) from public;
grant execute on function web_login_record(text),web_actor_record(),web_issue_key(text,text),
 web_recovery_actor(text),web_recover(uuid,text,text) to syswork_runtime;
revoke all on recovery_keys from syswork_runtime;
revoke select,update(password) on accounts from syswork_runtime;
grant select(id,email,name,active) on accounts to syswork_runtime;
