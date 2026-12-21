-- Staged service isolation. The legacy runtime remains usable until coordinated
-- cutover. Dedicated roles start NOLOGIN; deployment provisioner supplies
-- independent credentials outside the repository.
do $$ declare r text; begin
 foreach r in array array['syswork_operation','syswork_identity','syswork_console','syswork_worker','syswork_lead'] loop
  if not exists(select from pg_roles where rolname=r) then
   execute format('create role %I nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls',r);
  end if;
  if exists(select from pg_roles p where p.rolname=r and
    (p.rolsuper or p.rolbypassrls or p.rolcreaterole or p.rolcreatedb or p.rolreplication or
      exists(select from pg_auth_members m where m.member=p.oid))) then
   raise exception 'unsafe service role %',r;
  end if;
  execute format('grant usage on schema %I to %I',current_schema(),r);
 end loop;
end $$;

-- Session context is resolved without granting a listing of stored bearer digests.
-- Locks are held for the caller's transaction, even with SECURITY DEFINER.
create function service_session_context(p_token text,p_critical boolean)
returns table(member uuid,tenant uuid,branch uuid,actor uuid,role member_role,name text,org text,unit text,
 timezone text,segment text,expires_at timestamptz)
language sql security definer set search_path from current as $$
 select m.id,m.tenant,m.branch,m.actor,m.role,u.name,o.name,b.name,o.timezone,o.segment,
 least(s.expires_at,(select trial_end from subscriptions where tenant=o.id and status='avaliacao'))
 from sessions s join memberships m on m.id=s.member join accounts u on u.id=m.actor
 join branches b on b.id=m.branch and b.tenant=m.tenant join organizations o on o.id=m.tenant
 where s.token=p_token and s.expires_at>now() and web_mfa_session_valid(s.token)
 and (not p_critical or s.mfa_verified_at is not null or not web_mfa_actor_critical(m.actor))
 and m.active and u.active and b.active and o.active and eligible(o.id) for share of m,o,b
$$;
-- Identity-only lookup of eligible memberships used by login, rotation and recovery.
create function service_identity_member(p_actor uuid,p_member uuid)
returns table(id uuid,actor uuid,tenant uuid,branch uuid)
language sql security definer set search_path from current as $$
 select m.id,m.actor,m.tenant,m.branch from memberships m join organizations o on o.id=m.tenant
 join branches b on b.id=m.branch and b.tenant=m.tenant
 where m.actor=p_actor and (p_member is null or m.id=p_member) and m.active and o.active and b.active and eligible(o.id)
 order by m.id limit 1 for share of m,o,b
$$;
create function service_identity_branch(p_tenant uuid,p_branch uuid) returns boolean
language sql security definer set search_path from current as $$
 select exists(select 1 from branches b join organizations o on o.id=b.tenant
  where b.tenant=p_tenant and b.id=p_branch and o.active and b.active and eligible(o.id) for share of b,o)
$$;
create function service_devices(p_token text)
returns table(id uuid,device text,issued timestamptz,expires_at timestamptz,current boolean)
language sql security definer set search_path from current as $$
 select s.id,s.device,s.issued,s.expires_at,s.token=p_token from sessions s join memberships m on m.id=s.member
 where m.actor=web_mfa_context(p_token) and s.expires_at>now() order by s.issued desc
$$;

-- A compromised operation credential cannot choose arbitrary GUCs to impersonate
-- another tenant. A live session digest and the corresponding active actor and
-- membership in the target branch are also required. Cross-branch reporting
-- remains limited to memberships of the same actor and tenant.
-- This internal lookup validates the session and returns the actual role of
-- the authenticated actor in the requested unit in a single indexed query.
-- It runs as owner, avoiding recursive directory RLS inside fleet_branch/op_role.
create function service_actor_role(p_tenant uuid,p_branch uuid,p_transport boolean) returns text
language sql stable security definer set search_path from current as $$
 select target.role::text from sessions s join memberships m on m.id=s.member
 join memberships target on target.actor=m.actor and target.tenant=m.tenant and target.branch=p_branch
 join accounts a on a.id=m.actor and a.active
 join branches b on b.id=target.branch and b.tenant=target.tenant and b.active
 join branches source on source.id=m.branch and source.tenant=m.tenant and source.active
 join organizations o on o.id=m.tenant and o.active
 where p_tenant=nullif(current_setting('app.tenant',true),'')::uuid
 and p_branch=nullif(current_setting('app.branch',true),'')::uuid
 and s.token=nullif(current_setting('app.session',true),'') and s.expires_at>now()
 and (s.mfa_verified_at is not null or not exists(select from account_mfa f where f.actor=m.actor and f.enabled_at is not null))
 and m.active and target.active and m.tenant=p_tenant
 and m.actor=nullif(current_setting('app.actor',true),'')::uuid and eligible(o.id)
 and (not p_transport or o.segment='transportadora')
$$;
create function service_operation_scope(p_tenant uuid,p_branch uuid) returns boolean
language sql stable security definer set search_path from current as $$
 select service_actor_role(p_tenant,p_branch,false) is not null
$$;
-- Uncorrelated scalar subqueries evaluate the authenticated scope once per
-- statement. Return the pair itself, not a boolean that could be combined
-- with different GUC values if a statement changes them during evaluation.
create function service_operation_pair() returns uuid[]
language plpgsql stable security definer set search_path from current as $$
declare t uuid:=nullif(current_setting('app.tenant',true),'')::uuid;
 b uuid:=nullif(current_setting('app.branch',true),'')::uuid;
begin
 if service_operation_scope(t,b) then return array[t,b]; end if;
 return null;
end $$;
-- Row locks for business assignments without UPDATE privileges on identities.
create function service_lock_member(p_tenant uuid,p_branch uuid,p_actor uuid,p_roles text[])
returns table(actor uuid,name text) language sql security definer set search_path from current as $$
 select m.actor,u.name from memberships m join accounts u on u.id=m.actor
 where service_operation_scope(p_tenant,p_branch) and m.tenant=p_tenant and m.branch=p_branch
 and m.actor=p_actor and m.active and u.active and m.role::text=any(p_roles) for share of m
$$;
create function service_report_branches(p_tenant uuid,p_actor uuid)
returns table(id uuid,name text,role member_role) language sql security definer set search_path from current as $$
 select b.id,b.name,m.role from memberships m join branches b on b.tenant=m.tenant and b.id=m.branch
 where service_operation_scope(p_tenant,nullif(current_setting('app.branch',true),'')::uuid)
 and p_actor=nullif(current_setting('app.actor',true),'')::uuid
 and m.tenant=p_tenant and m.actor=p_actor and m.active and b.active
 and m.role in ('gestor_frota','admin','financeiro') order by b.name,b.id for share of m
$$;
do $$ declare s text:=current_schema(); f record; t record; begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=s and p.proname like 'service_%' loop
  execute format('alter function %I.%I(%s) set search_path to pg_catalog,%I,pg_temp',s,f.proname,f.args,s);
  execute format('revoke all on function %I.%I(%s) from public',s,f.proname,f.args);
 end loop;
 -- Only operation is subject to session-bound RLS: other services have their
 -- own explicitly restricted SQL grants and separate trust boundaries.
 for t in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname=s and c.relkind='r' and c.relforcerowsecurity
   and exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='tenant' and not a.attisdropped)
   and exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='branch' and not a.attisdropped) loop
  execute format('create policy service_session_scope on %I as restrictive to syswork_operation using(array[tenant,branch]=(select service_operation_pair())) with check(array[tenant,branch]=(select service_operation_pair()))',t.relname);
 end loop;
end $$;
create policy service_session_scope on catalog_requests as restrictive to syswork_operation
 using(tenant=(select (service_operation_pair())[1]))
 with check(tenant=(select (service_operation_pair())[1]));
-- Shared non-secret directories required by invoker RLS and business joins.
grant select(id,name,active) on accounts to syswork_operation,syswork_worker;
grant select(id,email,name,active) on accounts to syswork_identity,syswork_console;
grant select on organizations,branches,memberships,subscriptions,platform_plans to syswork_operation,syswork_identity,syswork_console,syswork_worker;
grant execute on function fleet_branch(uuid,uuid),op_role(uuid,uuid),internal_session() to syswork_operation,syswork_identity,syswork_console,syswork_worker;
grant execute on function service_session_context(text,boolean) to syswork_runtime,syswork_operation,syswork_identity;
grant execute on function service_operation_pair(),service_operation_scope(uuid,uuid),service_lock_member(uuid,uuid,uuid,text[]),service_report_branches(uuid,uuid) to syswork_operation,syswork_runtime;
grant execute on function service_identity_member(uuid,uuid),service_identity_branch(uuid,uuid),service_devices(text) to syswork_identity,syswork_runtime;
-- Operation: explicit business ACL, no direct session, identity mutation, lead,
-- console login, retention tick, MFA record or passkey/recovery function.
grant select,insert,update on contacts,counters,customers,excel_configuration,fleets,orders,outbox,policies,services,tire_lives,tires,vehicles to syswork_operation;
grant select,insert on attachments,audit,benchmark_consents,bi_inbox,bi_routes,bi_rules,catalog_requests,check_templates,depots,events,fleet_adjustment_reviews,fleet_adjustments,fleet_checks,fleet_conflicts,fleet_drivers,fleet_shifts,fuel_logs,fuel_reversals,maintenance_orders,maintenance_plans,maintenance_services,materials,odometer_readings,payments,purchases,receipts,revisions,service_prices,stock_entries,stock_reversals,support_grants,tire_cost_decisions,tire_cost_reversals,tire_inspections,tire_movements,vendors to syswork_operation;
grant select,insert,delete on items to syswork_operation;
grant select on bi_allocation,bi_fuel,bi_jobs,bi_lives,bi_position_allocations,bi_segments,effective_readings,excel_mock,fleet_adjusted,fleet_life_totals,fleet_usage,retreaders,tire_brands,tire_cost_current,tire_models,tire_sizes to syswork_operation;
grant update(revoked_at) on benchmark_consents,support_grants to syswork_operation;
grant update(priority,resolved,route,seen,title) on bi_inbox to syswork_operation;
grant update(destination,recipient) on bi_routes to syswork_operation;
grant update(config) on bi_rules to syswork_operation;
grant update(decision,note,reviewed,reviewer) on fleet_checks to syswork_operation;
grant update(resolution,resolved_at,reviewer) on fleet_conflicts to syswork_operation;
grant update(availability,category,expires,fingerprint,license,name,operator,suffix,version) on fleet_drivers to syswork_operation;
grant update(ended) on fleet_shifts to syswork_operation;
grant update(state) on fuel_logs to syswork_operation;
grant update(assignee,cost,entered,finished,lines,report,started,status,version) on maintenance_orders to syswork_operation;
grant update(cycle,due_date,due_km) on maintenance_plans to syswork_operation;
grant update(approved,received) on purchases to syswork_operation;
grant execute on function security_approval_consume(text,uuid,text,uuid,jsonb,jsonb) to syswork_operation;
-- Identity: no business writes, no console/retention execution. Critical request
-- snapshots have read-only access to the explicitly referenced records.
grant insert on accounts,memberships,organizations,branches to syswork_identity;
grant update(active) on memberships to syswork_identity;
grant select,insert,update on invitations to syswork_identity;
grant select on policies,tires,tire_lives,tire_movements,tire_cost_current,tire_cost_decisions,tire_cost_reversals,stock_entries,stock_reversals,materials,depots,fuel_logs,fuel_reversals to syswork_identity;
grant insert on audit to syswork_identity;
grant select,insert,update on login_limits to syswork_identity,syswork_console,syswork_lead;
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname=current_schema() and p.proname in (
 'web_login_record','web_actor_record','web_issue_key','web_recover','web_recovery_actor',
 'web_mfa_actor_critical','web_mfa_actor_enrolled','web_mfa_begin','web_mfa_enable','web_mfa_pending','web_mfa_record','web_mfa_status','web_mfa_use',
 'web_passkey_challenge_begin','web_passkey_credentials','web_passkey_list','web_passkey_login_finish','web_passkey_login_record','web_passkey_register_finish','web_passkey_registration_pending','web_passkey_revoke',
 'security_session_issue','security_session_end','security_session_rotate','security_session_revoke_member','security_session_revoke_device',
 'security_approval_open','security_approval_list','security_approval_review','security_approval_consume','security_signal','security_signal_list',
 'security_recovery_begin','security_recovery_finish','security_recovery_issue','security_recovery_pending','security_recovery_target') loop
  execute format('grant execute on function %s to syswork_identity',f.signature);
 end loop;
end $$;
-- Console: commercial and support control. No user credential/factor or ordinary
-- business mutation. Only console can suspend organizations and branches.
grant insert on organizations,branches,subscriptions,platform_plans,platform_events to syswork_console;
grant update(active) on organizations,branches to syswork_console;
grant update(plan,status,revision) on subscriptions to syswork_console;
grant select on platform_events,platform_plans,fleet_usage,retention_class_definitions,retention_holds,retention_policies,retention_policy_items,retention_runs,retention_run_items,retreaders,tire_brands,tire_models,tire_sizes,catalog_requests,support_grants,demo_requests,fleet_conflicts,bi_jobs to syswork_console;
grant select(id,email,active) on platform_users to syswork_console;
grant update(state) on catalog_requests to syswork_console;
grant select,insert,update on invitations to syswork_console;
grant insert on audit to syswork_console;
grant execute on function console_login_record(text),console_start(uuid,text,text,text,text),console_owner(text),console_end(text),security_session_close_org(uuid,uuid),publish_catalog_entry(text,text,uuid,uuid),retention_new_draft(text,uuid),retention_save_draft(uuid,text,jsonb,uuid),retention_approve(uuid,text,uuid),retention_hold(uuid,text,text,text,text,uuid),retention_release(uuid,text,uuid),retention_run_internal(text,uuid,uuid) to syswork_console;
-- Worker: background projections, preventive work, signals and approved
-- retention. No session/identity/console functions or general business writes.
grant select,update on outbox to syswork_worker;
grant select,insert,update on excel_mock to syswork_worker;
grant select on policies,tires,tire_lives,tire_inspections,tire_movements,tire_cost_decisions,tire_cost_reversals,tire_cost_current,vehicles,maintenance_services,maintenance_plans,fleet_drivers,fleet_shifts,check_templates,fleet_checks,materials,depots,stock_entries,purchases,fleet_conflicts,bi_routes,bi_rules,bi_fuel,fuel_logs,odometer_readings,effective_readings,bi_segments,bi_lives,bi_allocation,bi_position_allocations,fuel_reversals to syswork_worker;
grant select,insert on maintenance_orders,bi_jobs,bi_inbox to syswork_worker;
grant update(due,failures,last_success) on bi_jobs to syswork_worker;
grant update(priority,resolved,route,seen,title) on bi_inbox to syswork_worker;
grant select,insert on audit to syswork_worker;
grant execute on function retention_tick() to syswork_worker;
-- Anonymous leads: insert only; no read of personally identifying lead data.
grant insert(fingerprint,contact,company,email,fleet,subject,consent_version) on demo_requests to syswork_lead;
-- Invoker views used by critical authorization and background projections also
-- require read access to their adjustment ledger, never write access.
grant select on fleet_adjusted,fleet_adjustments,fleet_adjustment_reviews to syswork_identity,syswork_worker;

-- The identity/control directories historically bypass FORCE RLS for owner
-- routines. Preserve that owner boundary and the legacy/other-service ACLs,
-- while binding operation directory reads to an actual live session as well.
-- Revoked memberships remain visible inside the scoped branch for history joins.
alter table accounts enable row level security;
alter table memberships enable row level security;
alter table branches enable row level security;
alter table organizations enable row level security;
alter table fleet_usage enable row level security;
do $$ declare t text; begin
 foreach t in array array['accounts','memberships','branches','organizations','fleet_usage'] loop
   execute format('create policy service_directory_compat on %I using(true) with check(true)',t);
 end loop;
end $$;
create policy service_directory_scope on memberships as restrictive to syswork_operation
 using(array[tenant,branch]=(select service_operation_pair()));
create policy service_directory_scope on branches as restrictive to syswork_operation
 using(array[tenant,id]=(select service_operation_pair()));
create policy service_directory_scope on organizations as restrictive to syswork_operation
 using(id=(select (service_operation_pair())[1]));
create policy service_directory_scope on fleet_usage as restrictive to syswork_operation
 using(id=(select (service_operation_pair())[1]));
create policy service_directory_scope on subscriptions as restrictive to syswork_operation
 using(tenant=(select (service_operation_pair())[1]));
create policy service_directory_scope on accounts as restrictive to syswork_operation
 using(exists(select from memberships m where m.actor=accounts.id
   and array[m.tenant,m.branch]=(select service_operation_pair())));

-- The original invoker routines now encounter directory RLS recursively for
-- every operational row. Resolve the role inside fixed-path owner functions.
-- The operation login always requires the same authenticated session proof;
-- remaining trusted services preserve the pre-037 active membership checks.
create or replace function fleet_branch(org uuid,unit_id uuid) returns boolean
language sql stable security definer set search_path from current as $$
 select case when session_user='syswork_operation' then
   coalesce(service_actor_role(org,unit_id,false) in ('admin','gestor_frota','borracheiro','financeiro'),false)
 else org=nullif(current_setting('app.tenant',true),'')::uuid
 and unit_id=nullif(current_setting('app.branch',true),'')::uuid
 and exists(select from memberships m join accounts u on u.id=m.actor and u.active
  join branches b on b.tenant=m.tenant and b.id=m.branch and b.active
  join organizations o on o.id=m.tenant and o.active
  where m.tenant=org and m.branch=unit_id and m.active
   and m.actor=nullif(current_setting('app.actor',true),'')::uuid
   and m.role in ('admin','gestor_frota','borracheiro','financeiro')) end
$$;
create or replace function op_role(org uuid,unit_id uuid) returns text
language sql stable security definer set search_path from current as $$
 select case when session_user='syswork_operation' then service_actor_role(org,unit_id,true)
 else (select m.role::text from memberships m join accounts u on u.id=m.actor and u.active
  join organizations o on o.id=m.tenant and o.active and o.segment='transportadora'
  join branches b on b.id=m.branch and b.tenant=m.tenant and b.active
  where m.active and m.tenant=org and m.branch=unit_id
   and org=nullif(current_setting('app.tenant',true),'')::uuid
   and unit_id=nullif(current_setting('app.branch',true),'')::uuid
   and m.actor=nullif(current_setting('app.actor',true),'')::uuid) end
$$;
do $$ declare s text:=current_schema(); begin
 execute format('alter function %I.fleet_branch(uuid,uuid) set search_path to pg_catalog,%I,pg_temp',s,s);
 execute format('alter function %I.op_role(uuid,uuid) set search_path to pg_catalog,%I,pg_temp',s,s);
end $$;

-- Correlated fleet_branch evaluation inside legacy read policies repeats the
-- same verified role lookup many thousands of times in aggregate queries.
-- Compute the *authorized pair* once per statement, and compare each row
-- directly against it. Preserve original WITH CHECK policies on mutations.
create function service_fleet_pair() returns uuid[]
language plpgsql stable security invoker set search_path from current as $$
declare t uuid:=nullif(current_setting('app.tenant',true),'')::uuid;
 b uuid:=nullif(current_setting('app.branch',true),'')::uuid;
begin
 if fleet_branch(t,b) then return array[t,b]; end if;
 return null;
end $$;
revoke all on function service_fleet_pair() from public;
grant execute on function service_fleet_pair() to syswork_runtime,syswork_operation,syswork_identity,syswork_console,syswork_worker;
do $$ declare s text:=current_schema(); p record; changed int:=0; begin
 execute format('alter function %I.service_fleet_pair() set search_path to pg_catalog,%I,pg_temp',s,s);
 for p in select c.relname tbl,pol.polname name,pg_get_expr(pol.polqual,pol.polrelid) expr
  from pg_policy pol join pg_class c on c.oid=pol.polrelid
  join pg_namespace n on n.oid=c.relnamespace where n.nspname=s
  and pg_get_expr(pol.polqual,pol.polrelid) like '%fleet_branch(tenant, branch)%'
 loop
   execute format('alter policy %I on %I.%I using (%s)',p.name,s,p.tbl,
    replace(p.expr,'fleet_branch(tenant, branch)','(array[tenant,branch]=(select service_fleet_pair()))'));
   changed:=changed+1;
 end loop;
 if changed<7 then raise exception 'Expected fleet policy optimization was not applied'; end if;
end $$;
