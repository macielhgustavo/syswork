import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { pool, transaction, type Db } from "../../../packages/db";
import { connectionOptions } from "../../../packages/db/connection";

const url = process.env.IDENTITY_DATABASE_URL;
export const identity = new Pool({
  ...connectionOptions(url),
  max: 3,
  connectionTimeoutMillis: 8000,
  statement_timeout: process.env.VERCEL === "1" ? undefined : 10000,
  idleTimeoutMillis: 5000,
  allowExitOnIdle: true,
});
if (process.env.VERCEL === "1") attachDatabasePool(identity);
identity.on("error", () =>
  console.error(JSON.stringify({ event: "identity.connection_lost" })),
);

export async function verifyIdentity() {
  if (!url || !process.env.DATABASE_URL)
    throw Error("Conexão de identidade ausente.");
  const target = new URL(url),
    runtime = new URL(process.env.DATABASE_URL);
  if (
    target.host !== runtime.host ||
    target.pathname !== runtime.pathname ||
    target.username.split(".").slice(1).join(".") !==
      runtime.username.split(".").slice(1).join(".") ||
    !target.password ||
    decodeURIComponent(target.password) ===
      decodeURIComponent(runtime.password) ||
    target.username.split(".")[0] !== "syswork_identity"
  )
    throw Error("Destino ou papel de identidade inválido.");
  const check = `select current_database() db,current_schema() ns,current_user as role,
    rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication or
    has_schema_privilege(current_schema(),'CREATE') or exists(
      select from pg_roles other where other.rolname<>current_user
      and pg_has_role(current_user,other.oid,'MEMBER')) elevated,
    has_table_privilege('sessions','INSERT') issuer,
    has_table_privilege('tires','SELECT') fleet,
    has_function_privilege('web_login_record(text)','EXECUTE') credentials,
    has_function_privilege('web_mfa_record(uuid,text)','EXECUTE') mfa,
    has_function_privilege('web_passkey_list(text)','EXECUTE') passkeys
    from pg_roles where rolname=current_user`;
  const [a, b] = await Promise.all([pool.query(check), identity.query(check)]);
  const app = a.rows[0],
    auth = b.rows[0];
  if (
    !app ||
    app.elevated ||
    !app.fleet ||
    !auth ||
    auth.role !== "syswork_identity" ||
    auth.db !== app.db ||
    auth.ns !== app.ns ||
    auth.elevated ||
    auth.fleet ||
    !auth.issuer ||
    !auth.credentials ||
    !auth.mfa || !auth.passkeys || app.mfa || app.passkeys ||
    app.issuer ||
    app.credentials
  )
    throw Error("Separação de identidade inválida.");
}
export function identityTransaction<T>(fn: (db: Db) => Promise<T>) {
  return transaction(fn, identity);
}
