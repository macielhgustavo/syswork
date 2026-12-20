-- O runtime não lê a lista de códigos, sessões ou hashes internos.
create function console_login_record(p_email text) returns table(id uuid,password text)
language sql stable security definer set search_path from current as $$
 select u.id,u.password from platform_users u where u.email=p_email and u.active
$$;
create function console_owner(p_digest text) returns table(owner_id uuid)
language sql stable security definer set search_path from current as $$
 select s.owner_id from platform_sessions s join platform_users u on u.id=s.owner_id
 where s.digest=p_digest and s.expires_at>now() and u.active
$$;
create or replace function internal_session() returns boolean
language sql stable security definer set search_path from current as $$
 select exists(select from console_owner(nullif(current_setting('app.platform',true),'')))
$$;
create function console_start(p_user uuid,p_password text,p_code text,p_old text,p_new text)
returns boolean language plpgsql security definer set search_path from current as $$
begin
 perform 1 from platform_users where id=p_user and active and password=p_password for share;
 if not found then return false; end if;
 update platform_codes set used_at=clock_timestamp()
 where owner_id=p_user and digest=p_code and used_at is null;
 if not found then return false; end if;
 delete from platform_sessions where owner_id=p_user and (digest=p_old or expires_at<=now());
 insert into platform_sessions(owner_id,digest,expires_at) values(p_user,p_new,now()+interval '30 minutes');
 return true;
end $$;
create function console_end(p_digest text) returns void
language sql security definer set search_path from current as $$
 delete from platform_sessions where digest=p_digest
$$;
revoke all on function console_login_record(text),console_owner(text),internal_session(),
 console_start(uuid,text,text,text,text),console_end(text) from public;
grant execute on function console_login_record(text),console_owner(text),internal_session(),
 console_start(uuid,text,text,text,text),console_end(text) to syswork_runtime;
revoke all on platform_users,platform_codes,platform_sessions from syswork_runtime;
revoke update(used_at) on platform_codes from syswork_runtime;
grant select(id,email,active) on platform_users to syswork_runtime;
alter table platform_users enable row level security;
create policy console_directory on platform_users for select using(internal_session());
