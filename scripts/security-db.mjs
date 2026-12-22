// Read-only inspection of a migrated local/CI database using the runtime role.
// No user rows, credentials, session tokens or connection strings are read.
import { existsSync } from "node:fs";
import pg from "pg";

if (existsSync(".env")) process.loadEnvFile(".env");
const url = new URL(process.env.DATABASE_URL || "");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
  throw Error("Auditoria automática exige PostgreSQL descartável em loopback.");
const db = new pg.Client({ connectionString: url.href });
const violations = [];
const check = (ok, code, object = "") => {
  if (!ok) violations.push({ code, object });
};
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
await db.connect();
try {
  await db.query("begin read only");
  const [context] = await rows("select current_schema() schema,current_user role");
  const { schema, role } = context;
  check(role === "syswork_runtime", "unexpected_runtime", role);
  const roles = await rows(`select rolname,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication
    from pg_roles where pg_has_role(current_user,oid,'MEMBER')`);
  for (const r of roles) {
    check(!r.rolsuper && !r.rolbypassrls && !r.rolcreaterole && !r.rolcreatedb && !r.rolreplication,
      "privileged_role", r.rolname);
    check(r.rolname === role, "unexpected_role_membership", r.rolname);
  }
  const [ns] = await rows("select has_schema_privilege(current_user,$1,'CREATE') can_create",[schema]);
  check(!ns.can_create,"runtime_schema_create",schema);
  const tables = await rows(`select c.relname name,c.relrowsecurity rls,c.relforcerowsecurity forced,
    pg_has_role(current_user,c.relowner,'MEMBER') owned,
    exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='tenant' and not a.attisdropped) tenant,
    exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='branch' and not a.attisdropped) branch,
    has_table_privilege(current_user,c.oid,'SELECT') can_read,
    has_table_privilege(current_user,c.oid,'INSERT') can_insert,
    has_table_privilege(current_user,c.oid,'UPDATE') can_update,
    has_table_privilege(current_user,c.oid,'DELETE') can_delete,
    has_table_privilege(current_user,c.oid,'TRUNCATE') can_truncate,
    exists(select from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where a.grantee=0) public_acl
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname=$1 and c.relkind in ('r','p') order by c.relname`,[schema]);
  // Only these identity/control-plane tables are intentionally outside FORCE RLS.
  // Do not add an exception without explicit review of its threat and compensating controls.
  const knownExceptions = new Set(["accounts","branches","fleet_usage","login_limits","memberships","organizations",
    "platform_codes","platform_sessions","platform_users","recovery_keys","retention_class_definitions",
    "retention_holds","retention_policies","retention_policy_items","retention_run_items","retention_runs",
    "retreaders","schema_versions","sessions","tire_brands","tire_models","tire_sizes"]);
  for (const t of tables) {
    check(!t.owned, "runtime_owns_table", t.name);
    check(!t.can_truncate, "runtime_can_truncate", t.name);
    check(!t.public_acl, "public_table_grant", t.name);
    check(t.forced && t.rls || knownExceptions.has(t.name), "missing_force_rls", t.name);
    if (t.tenant && t.branch && t.name !== "memberships")
      check(t.forced && t.rls, "unscoped_operational_table", t.name);
  }
  const byName = new Map(tables.map(t => [t.name,t]));
  for (const name of ["audit","platform_events","receipts","payments","events","revisions","tire_cost_decisions","tire_cost_reversals","fleet_adjustments","fleet_adjustment_reviews"]) {
    const t=byName.get(name);
    check(t && !t.can_update && !t.can_delete, "mutable_history", name);
  }
  for(const name of ["schema_versions","platform_sessions","platform_codes","recovery_keys","account_mfa","account_passkeys","passkey_challenges","perimeter_slots","audit_heads","audit_seals","security_approvals","security_signals","security_recovery_grants"]){
    const t=byName.get(name);
    check(t && !t.can_read && !t.can_insert && !t.can_update && !t.can_delete,"sensitive_table_access",name);
  }
  const sessions=byName.get("sessions");
  check(sessions&&!sessions.can_insert&&!sessions.can_update&&!sessions.can_delete,"direct_session_write","sessions");
  const [auditor]=await rows("select rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication from pg_roles where rolname='syswork_audit_reader'");
  check(auditor&&!Object.values(auditor).some(Boolean),"unsafe_audit_reader");
  const auditorMemberships=await rows("select rolname from pg_roles where pg_has_role('syswork_audit_reader',oid,'MEMBER') and rolname<>'syswork_audit_reader'");
  check(auditorMemberships.length===0,"unexpected_audit_role_membership");
  const [trigger]=await rows("select exists(select from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=$1 and c.relname='audit' and t.tgname='audit_integrity' and t.tgenabled in ('O','A')) enabled",[schema]);
  check(trigger.enabled,"audit_integrity_disabled");
  const [reader]=await rows("select has_table_privilege('syswork_audit_reader',format('%I.audit',$1::text),'SELECT') raw_audit,has_table_privilege('syswork_audit_reader',format('%I.audit_seals',$1::text),'UPDATE') seal_write,has_function_privilege(current_user,format('%I.security_audit_verify()',$1::text),'EXECUTE') runtime_verify",[schema]);
  check(!Object.values(reader).some(Boolean),"unsafe_audit_access");
  for(const name of ["tire_brands","tire_models","tire_sizes","retreaders"]){
    const t=byName.get(name);
    check(t && !t.can_insert && !t.can_update && !t.can_delete,"global_catalog_write",name);
  }
  for(const name of ["accounts","platform_users"]){
    const [p] = await rows("select has_column_privilege(current_user,format('%I.%I',$1::text,$2::text),'password','SELECT') readable, has_column_privilege(current_user,format('%I.%I',$1::text,$2::text),'password','UPDATE') writable",[schema,name]);
    check(!p.readable && !p.writable,"direct_password_access",name);
  }
  const views = await rows(`select c.relname name,coalesce('security_invoker=true'=any(c.reloptions),false) invoker
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=$1 and c.relkind='v'
    and has_table_privilege(current_user,c.oid,'SELECT')`,[schema]);
  for(const v of views) check(v.invoker,"owner_privileged_view",v.name);
  const functions = await rows(`select p.proname name,
      coalesce('search_path=pg_catalog, '||quote_ident(n.nspname)||', pg_temp'=any(p.proconfig),false) safe_path,
      exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') public_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=$1 and p.prosecdef and p.prokind='f'
    and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')`,[schema]);
  check(tables.length >= 86 && functions.length >= 60,"incomplete_schema");
  for(const f of functions){
    check(f.safe_path,"unsafe_definer_path",f.name);
    check(!f.public_execute,"public_definer_execute",f.name);
  }
  // Service ACLs are inspected even while the legacy runtime remains enabled.
  // No wildcard trust: new SECURITY DEFINER grants require explicit review.
  const shared=["fleet_branch","op_role","internal_session"];
  const allowed={
    operation:[...shared,"service_session_context","service_operation_scope","service_operation_pair","service_lock_member","service_report_branches","security_approval_consume"],
    identity:[...shared,"service_session_context","service_identity_member","service_identity_branch","service_devices",
      "web_login_record","web_actor_record","web_issue_key","web_recover","web_recovery_actor",
      "web_mfa_actor_critical","web_mfa_actor_enrolled","web_mfa_begin","web_mfa_enable","web_mfa_pending","web_mfa_record","web_mfa_status","web_mfa_use",
      "web_passkey_challenge_begin","web_passkey_credentials","web_passkey_list","web_passkey_login_finish","web_passkey_login_record","web_passkey_register_finish","web_passkey_registration_pending","web_passkey_revoke",
      "security_session_issue","security_session_end","security_session_rotate","security_session_revoke_member","security_session_revoke_device",
      "security_approval_open","security_approval_list","security_approval_review","security_approval_consume","security_signal","security_signal_list",
      "security_recovery_begin","security_recovery_finish","security_recovery_issue","security_recovery_pending","security_recovery_target"],
    console:[...shared,"console_login_record","console_start","console_owner","console_end","security_session_close_org","publish_catalog_entry",
      "retention_new_draft","retention_save_draft","retention_approve","retention_hold","retention_release","retention_run_internal"],
    worker:[...shared,"retention_tick"],
    lead:[],
  };
  for(const [service,permitted] of Object.entries(allowed)){
    const serviceRole="syswork_"+service;
    const [props]=await rows("select rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication from pg_roles where rolname=$1",[serviceRole]);
    check(props&&!Object.values(props).some(Boolean),"unsafe_service_role",serviceRole);
    if(!props)continue;
    const inherited=await rows("select rolname from pg_roles where pg_has_role($1,oid,'MEMBER') and rolname<>$1",[serviceRole]);
    check(inherited.length===0,"unexpected_service_membership",serviceRole);
    const [acl]=await rows("select has_schema_privilege($1,$2,'CREATE') creates",[serviceRole,schema]);
    check(!acl.creates,"service_schema_create",serviceRole);
    const called=await rows(`select p.proname name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname=$1 and p.prosecdef and has_function_privilege($2,p.oid,'EXECUTE')`,[schema,serviceRole]);
    for(const fn of called)check(permitted.includes(fn.name),"unexpected_service_definer",serviceRole+":"+fn.name);
    for(const name of ["sessions","platform_sessions","platform_codes","recovery_keys","account_mfa","account_passkeys","passkey_challenges","perimeter_slots","audit_heads","audit_seals","security_approvals","security_signals","security_recovery_grants"]){
      const [priv]=await rows(`select has_any_column_privilege($1,format('%I.%I',$2::text,$3::text),'SELECT,INSERT,UPDATE,REFERENCES') col,
        has_table_privilege($1,format('%I.%I',$2::text,$3::text),'DELETE,TRUNCATE') tbl`,[serviceRole,schema,name]);
      check(!priv.col&&!priv.tbl,"service_sensitive_table_access",serviceRole+":"+name);
    }
    for(const name of ["accounts","platform_users"]){
      const [priv]=await rows("select has_column_privilege($1,format('%I.%I',$2::text,$3::text),'password','SELECT,UPDATE') access",[serviceRole,schema,name]);
      check(!priv.access,"service_password_access",serviceRole+":"+name);
    }
    for(const name of ["orders","customers","vehicles","tires","payments","stock_entries"]){
      if(service==="operation")continue;
      const [priv]=await rows(`select has_any_column_privilege($1,format('%I.%I',$2::text,$3::text),'INSERT,UPDATE') col,
        has_table_privilege($1,format('%I.%I',$2::text,$3::text),'DELETE,TRUNCATE') tbl`,[serviceRole,schema,name]);
      check(!priv.col&&!priv.tbl,"service_business_write",serviceRole+":"+name);
    }
    if(service==="lead"){
      const [priv]=await rows("select has_any_column_privilege($1,format('%I.demo_requests',$2::text),'SELECT,UPDATE') access",[serviceRole,schema]);
      check(!priv.access,"service_lead_read",serviceRole);
    }
    for(const t of tables){
      const [priv]=await rows("select has_table_privilege($1,format('%I.%I',$2::text,$3::text),'TRUNCATE') truncate,pg_has_role($1,c.relowner,'MEMBER') owns from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname=$2 and c.relname=$3",[serviceRole,schema,t.name]);
      check(!priv.truncate&&!priv.owns,"service_table_control",serviceRole+":"+t.name);
    }
  }
  // Independent perimeter roles have no business tables or counter storage access.
  for(const [principal,entry] of [["syswork_perimeter","perimeter_admit"],["syswork_perimeter_monitor","perimeter_snapshot"]]){
    const [props]=await rows(`select rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,
      has_schema_privilege($1,$2,'CREATE') creates,
      exists(select from pg_roles where rolname<>$1 and pg_has_role($1,oid,'MEMBER')) inherits
      from pg_roles where rolname=$1`,[principal,schema]);
    check(props&&!Object.values(props).some(Boolean),"unsafe_perimeter_role",principal);
    if(!props)continue;
    const access=await rows(`select c.relname name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=$2 and c.relkind in ('r','p','v','m','f')
      and (pg_has_role($1,c.relowner,'MEMBER') or has_any_column_privilege($1,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') or
      has_table_privilege($1,c.oid,'DELETE,TRUNCATE,TRIGGER'))`,[principal,schema]);
    check(access.length===0,"perimeter_role_table",principal);
    const calls=await rows(`select p.proname name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname=$2 and (p.prosecdef or p.proname='perimeter_take') and has_function_privilege($1,p.oid,'EXECUTE')`,[principal,schema]);
    check(calls.length===1&&calls[0].name===entry,"perimeter_role_function",principal);
  }
  const leaked=await rows(`select p.proname name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname=$1 and p.proname in ('perimeter_admit','perimeter_take','perimeter_snapshot') and
     (has_function_privilege(current_user,p.oid,'EXECUTE') or exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE'))`,[schema]);
  check(leaked.length===0,"perimeter_runtime_function");
  // Independent, normally disabled cryptographic maintenance identities.
  for(const [rotator,prefix,expected] of [
    ["syswork_mfa_rotator","mfa",{account_mfa:{read:["actor","version","secret_box"],write:["secret_box"]},
      security_recovery_grants:{read:["actor","pending_version","pending_box"],write:["pending_box"]}}],
    ["syswork_cnh_rotator","cnh",{fleet_drivers:{read:["id","tenant","branch","license","suffix","fingerprint","version"],write:["license","fingerprint"]}}],
  ]){
  const [maintenance]=await rows("select rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication from pg_roles where rolname=$1",[rotator]);
  check(maintenance&&!Object.values(maintenance).some(Boolean),"unsafe_"+prefix+"_rotator");
  if(maintenance){
    const [props]=await rows(`select has_schema_privilege($1,$2,'CREATE') creates,
      exists(select from pg_roles where rolname<>$1 and pg_has_role($1,oid,'MEMBER')) inherits,
      exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=$2 and p.prosecdef
        and has_function_privilege($1,p.oid,'EXECUTE')) definer`,[rotator,schema]);
    check(!Object.values(props).some(Boolean),"unsafe_"+prefix+"_rotator");
    const columns=await rows(`select c.relname tbl,a.attname col,
      has_column_privilege($1,c.oid,a.attnum,'SELECT') readable,
      has_column_privilege($1,c.oid,a.attnum,'UPDATE') writable,
      has_column_privilege($1,c.oid,a.attnum,'INSERT,REFERENCES') other
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid where n.nspname=$2 and c.relkind in ('r','p','v','m')
      and a.attnum>0 and not a.attisdropped`,[rotator,schema]);
    for(const c of columns){
      const allow=expected[c.tbl];
      check(c.readable===Boolean(allow?.read.includes(c.col))&&c.writable===(Boolean(allow?.write.includes(c.col)))&&!c.other,
        prefix+"_rotator_column",c.tbl+"."+c.col);
    }
    const access=await rows(`select c.relname tbl,has_table_privilege($1,c.oid,'INSERT,DELETE,TRUNCATE,TRIGGER,REFERENCES') other,
      pg_has_role($1,c.relowner,'MEMBER') owns from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=$2 and c.relkind in ('r','p','v','m')`,[rotator,schema]);
    for(const a of access)check(!a.other&&!a.owns,prefix+"_rotator_table",a.tbl);
    for(const name of Object.keys(expected)){
      const policies=await rows(`select policyname,cmd,qual,with_check,roles=array[$3::name] only_rotator from pg_policies where schemaname=$1
        and tablename=$2 and $3::name=any(roles)`,[schema,name,rotator]);
      check(policies.length===2&&policies.every(p=>p.only_rotator)&&policies.some(p=>p.cmd==="SELECT")&&policies.some(p=>p.cmd==="UPDATE"&&
        p.with_check?.includes("v2")&&p.with_check?.includes(prefix==="mfa"?"vault":"fingerprint")&&!/\bor\b/i.test(p.with_check)),prefix+"_rotator_policy",name);
    }
  }
  }
  for(const role of ["syswork_runtime","syswork_operation","syswork_worker"]){
    const [priv]=await rows("select has_column_privilege($1,format('%I.fleet_drivers',$2::text),'license','SELECT') readable",[role,schema]);
    check(!priv.readable,"cnh_runtime_ciphertext",role);
  }
  const scoped=await rows(`select tablename name,permissive,roles=array['syswork_operation']::name[] only_operation,qual,with_check from pg_policies where schemaname=$1 and policyname='service_session_scope'`,[schema]);
  for(const t of tables.filter(t=>t.tenant&&t.branch&&t.forced||t.name==="catalog_requests")){
    const p=scoped.find(p=>p.name===t.name);
    check(p&&p.permissive==="RESTRICTIVE"&&p.only_operation&&p.qual===p.with_check&&
      p.qual.includes("service_operation_pair()")&&
      (t.name==="catalog_requests"?p.qual.includes("tenant ="):p.qual.includes("ARRAY[tenant, branch]"))&&!/\bor\b/i.test(p.qual),"missing_session_scope",t.name);
  }
  const directories=await rows(`select tablename name,permissive,roles=array['syswork_operation']::name[] only_operation,qual
      from pg_policies where schemaname=$1 and policyname='service_directory_scope'`,[schema]);
  for(const name of ["accounts","memberships","branches","organizations","fleet_usage","subscriptions"]){
    const p=directories.find(p=>p.name===name);
    check(byName.get(name)?.rls&&p&&p.permissive==="RESTRICTIVE"&&p.only_operation&&p.qual.includes("service_operation_pair()")&&!/\bor\b/i.test(p.qual),"missing_directory_scope",name);
  }
  const result = { schema, role, tables:tables.length, forcedRls:tables.filter(t=>t.rls&&t.forced).length,
    exceptions:tables.filter(t=>!t.forced).map(t=>t.name), views:views.length, definerFunctions:functions.length, serviceRoles:Object.keys(allowed).length, sessionBoundPolicies:scoped.length+directories.length, violations,
    residualRisk:"Runtime legado mantém privilégios até o corte coordenado. Identity e console ainda são confiáveis; separar credenciais não equivale a separar processos." };
  console.log(JSON.stringify(result,null,2));
  if(violations.length) process.exitCode=1;
} finally {
  await db.query("rollback").catch(()=>{});
  await db.end();
}
