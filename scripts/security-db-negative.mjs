// Negative control: create/revoke deliberately weak permissions only inside the
// random disposable database created by scripts/test-env.mjs. Never run on a
// persistent or remote database. All data in this database is synthetic.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import pg from "pg";
const admin = new URL(process.env.DATABASE_ADMIN_URL || "");
const runtime = new URL(process.env.DATABASE_URL || "");
const disposable = /^\/sw_test_[a-f0-9]{32}$/;
assert.ok(["127.0.0.1","localhost","[::1]"].includes(admin.hostname));
assert.equal(admin.host,runtime.host);
assert.ok(disposable.test(admin.pathname));
assert.equal(admin.pathname,runtime.pathname);
const db = new pg.Client({ connectionString: admin.href });
function audit(expected) {
  const child = spawnSync(process.execPath, ["scripts/security-db.mjs"], {
    env: process.env, encoding: "utf8", timeout: 15000,
  });
  assert.equal(child.status, expected ? 1 : 0, "unexpected audit exit: "+child.stdout.slice(-10000));
  const result = JSON.parse(child.stdout);
  if (expected) assert.ok(result.violations.some(v => v.code === expected));
  else assert.deepEqual(result.violations, []);
}
await db.connect();
try {
  audit();
  // These are regression checks, not permissions that are ever allowed in release.
  const scenarios = [
    ["grant select on perimeter_slots to syswork_runtime","revoke select on perimeter_slots from syswork_runtime","sensitive_table_access"],
    ["grant select on accounts to syswork_perimeter","revoke select on accounts from syswork_perimeter","perimeter_role_table"],
    ["grant execute on function perimeter_take(text,int) to syswork_perimeter","revoke execute on function perimeter_take(text,int) from syswork_perimeter","perimeter_role_function"],
    ["grant execute on function perimeter_admit(text,text,int,int) to syswork_perimeter_monitor","revoke execute on function perimeter_admit(text,text,int,int) from syswork_perimeter_monitor","perimeter_role_function"],
    ["grant execute on function perimeter_snapshot() to syswork_operation","revoke execute on function perimeter_snapshot() from syswork_operation","unexpected_service_definer"],
    ["grant select on account_passkeys to syswork_runtime","revoke select on account_passkeys from syswork_runtime","sensitive_table_access"],
    ["grant select on passkey_challenges to syswork_runtime","revoke select on passkey_challenges from syswork_runtime","sensitive_table_access"],
    ["grant select on account_mfa to syswork_runtime","revoke select on account_mfa from syswork_runtime","sensitive_table_access"],
    ["grant update on sessions to syswork_runtime","revoke update on sessions from syswork_runtime","direct_session_write"],
    ["grant select on audit_seals to syswork_runtime","revoke select on audit_seals from syswork_runtime","sensitive_table_access"],
    ["grant update on security_approvals to syswork_runtime","revoke update on security_approvals from syswork_runtime","sensitive_table_access"],
    ["grant select on security_recovery_grants to syswork_runtime","revoke select on security_recovery_grants from syswork_runtime","sensitive_table_access"],
    ["alter table audit disable trigger audit_integrity","alter table audit enable trigger audit_integrity","audit_integrity_disabled"],
    ["grant update on audit to syswork_runtime","revoke update on audit from syswork_runtime","mutable_history"],
    ["alter table audit no force row level security","alter table audit force row level security","missing_force_rls"],
    ["grant execute on function console_end(text) to public","revoke execute on function console_end(text) from public","public_definer_execute"],
    ["alter function console_end(text) set search_path to public","alter function console_end(text) set search_path to pg_catalog,public,pg_temp","unsafe_definer_path"],
    ["grant execute on function security_session_issue(uuid,text,boolean,text,boolean) to syswork_operation","revoke execute on function security_session_issue(uuid,text,boolean,text,boolean) from syswork_operation","unexpected_service_definer"],
    ["grant select(token) on sessions to syswork_operation","revoke select(token) on sessions from syswork_operation","service_sensitive_table_access"],
    ["grant update on orders to syswork_worker","revoke update on orders from syswork_worker","service_business_write"],
    ["grant select on demo_requests to syswork_lead","revoke select on demo_requests from syswork_lead","service_lead_read"],
    ["alter policy service_session_scope on customers to syswork_runtime","alter policy service_session_scope on customers to syswork_operation","missing_session_scope"],
    ["grant syswork_console to syswork_operation","revoke syswork_console from syswork_operation","unexpected_service_membership"],
    ["grant select(recovery_digests) on account_mfa to syswork_mfa_rotator","revoke select(recovery_digests) on account_mfa from syswork_mfa_rotator","mfa_rotator_column"],
    ["grant select(license) on fleet_drivers to syswork_operation","revoke select(license) on fleet_drivers from syswork_operation","cnh_runtime_ciphertext"],
    ["grant select(name) on fleet_drivers to syswork_cnh_rotator","revoke select(name) on fleet_drivers from syswork_cnh_rotator","cnh_rotator_column"],
    ["grant update(suffix) on fleet_drivers to syswork_cnh_rotator","revoke update(suffix) on fleet_drivers from syswork_cnh_rotator","cnh_rotator_column"],
    ["grant delete on fleet_drivers to syswork_cnh_rotator","revoke delete on fleet_drivers from syswork_cnh_rotator","cnh_rotator_table"],
    ["grant update(last_step) on account_mfa to syswork_mfa_rotator","revoke update(last_step) on account_mfa from syswork_mfa_rotator","mfa_rotator_column"],
    ["grant delete on account_mfa to syswork_mfa_rotator","revoke delete on account_mfa from syswork_mfa_rotator","mfa_rotator_table"],
    ["grant execute on function web_mfa_record(uuid,text) to syswork_mfa_rotator","revoke execute on function web_mfa_record(uuid,text) from syswork_mfa_rotator","unsafe_mfa_rotator"],
    ["alter policy mfa_rotation_write on account_mfa with check(true)", "alter policy mfa_rotation_write on account_mfa with check(secret_box ~ '^v2\\.vault:v[1-9][0-9]{0,8}:[A-Za-z0-9+/]{80}$')","mfa_rotator_policy"],
  ];
  for(const [weaken,restore,expected] of scenarios) {
    await db.query(weaken);
    try { audit(expected); }
    finally { await db.query(restore); }
  }
  audit();
  console.log("Gate de privilégios: "+scenarios.length+" regressões detectadas, estado final validado.");
} finally {
  await db.end();
}
