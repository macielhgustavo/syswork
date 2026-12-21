-- Separate, normally disabled maintenance login. It can read the two encrypted
-- boxes and replace only their ciphertext; no session, password, TOTP counter,
-- recovery-code, approval, business data or account-management privilege.
do $$ begin
 if not exists(select from pg_roles where rolname='syswork_mfa_rotator') then
  create role syswork_mfa_rotator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
 end if;
 if exists(select from pg_roles p where p.rolname='syswork_mfa_rotator' and
  (p.rolcanlogin or p.rolinherit or p.rolsuper or p.rolbypassrls or p.rolcreaterole or p.rolcreatedb or p.rolreplication or
   exists(select from pg_auth_members m where m.member=p.oid))) then
  raise exception 'unsafe MFA maintenance role';
 end if;
 execute format('grant usage on schema %I to syswork_mfa_rotator',current_schema());
end $$;
grant select(actor,version,secret_box),update(secret_box) on account_mfa to syswork_mfa_rotator;
grant select(actor,pending_version,pending_box),update(pending_box) on security_recovery_grants to syswork_mfa_rotator;
create policy mfa_rotation_read on account_mfa for select to syswork_mfa_rotator using(true);
create policy mfa_rotation_write on account_mfa for update to syswork_mfa_rotator
 using(true) with check(secret_box ~ '^v2\.vault:v[1-9][0-9]{0,8}:[A-Za-z0-9+/]{80}$');
create policy mfa_rotation_read on security_recovery_grants for select to syswork_mfa_rotator using(pending_box is not null);
create policy mfa_rotation_write on security_recovery_grants for update to syswork_mfa_rotator
 using(pending_box is not null) with check(pending_box ~ '^v2\.vault:v[1-9][0-9]{0,8}:[A-Za-z0-9+/]{80}$');
