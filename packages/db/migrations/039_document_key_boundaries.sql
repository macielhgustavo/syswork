-- Normal application and worker never need the encrypted CNH value. The
-- separate maintenance login is enabled only in an approved rotation window.
revoke select on fleet_drivers from syswork_runtime,syswork_operation,syswork_worker;
grant select(id,tenant,branch,at,name,operator,suffix,fingerprint,category,expires,availability,version)
 on fleet_drivers to syswork_runtime,syswork_operation;
grant select(id,tenant,branch,name,expires,availability) on fleet_drivers to syswork_worker;

do $$ begin
 if not exists(select from pg_roles where rolname='syswork_cnh_rotator') then
  create role syswork_cnh_rotator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
 end if;
 if exists(select from pg_roles p where p.rolname='syswork_cnh_rotator' and
  (p.rolcanlogin or p.rolinherit or p.rolsuper or p.rolbypassrls or p.rolcreaterole or p.rolcreatedb or p.rolreplication or
   exists(select from pg_auth_members m where m.member=p.oid))) then
  raise exception 'unsafe CNH maintenance role';
 end if;
 execute format('grant usage on schema %I to syswork_cnh_rotator',current_schema());
end $$;
-- Avoid evaluating the old shared policies (op_role) for the maintenance login.
-- Preserve the existing role and scope checks of all normal writers.
alter policy visible on fleet_drivers to syswork_runtime,syswork_operation,syswork_worker,current_user;
alter policy creation on fleet_drivers to syswork_runtime,syswork_operation,current_user;
alter policy changes on fleet_drivers to syswork_runtime,syswork_operation,current_user;
grant select(id,tenant,branch,license,suffix,fingerprint,version),update(license,fingerprint) on fleet_drivers to syswork_cnh_rotator;
create policy cnh_rotation_read on fleet_drivers for select to syswork_cnh_rotator using(true);
create policy cnh_rotation_write on fleet_drivers for update to syswork_cnh_rotator
 using(octet_length(license)>0) with check(
  encode(license,'escape') ~ '^v2\.[a-z0-9][a-z0-9_-]{0,31}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{15}\.[A-Za-z0-9_-]{22}$'
  and fingerprint ~ '^v2\.[a-z0-9][a-z0-9_-]{0,31}\.[a-f0-9]{64}$');
