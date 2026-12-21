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
  for(const name of ["schema_versions","platform_sessions","platform_codes","recovery_keys","account_mfa","account_passkeys","passkey_challenges","audit_heads","audit_seals","security_approvals","security_signals","security_recovery_grants"]){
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
  const result = { schema, role, tables:tables.length, forcedRls:tables.filter(t=>t.rls&&t.forced).length,
    exceptions:tables.filter(t=>!t.forced).map(t=>t.name), views:views.length, definerFunctions:functions.length, violations,
    residualRisk:"Runtime ainda é confiável para provas criptográficas e possui privilégios legados de identidade/leitura de sessão e retenção. Escrita direta de sessão e selos revogada." };
  console.log(JSON.stringify(result,null,2));
  if(violations.length) process.exitCode=1;
} finally {
  await db.query("rollback").catch(()=>{});
  await db.end();
}
