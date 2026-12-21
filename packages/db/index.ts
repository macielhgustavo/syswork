import { attachDatabasePool } from "@vercel/functions";
import { existsSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
import { connectionOptions, validDeployment } from "./connection";
const serverless = process.env.VERCEL === "1";
if (!serverless && !process.env.SYSWORK_MANAGED_ENV && existsSync(".env"))
  process.loadEnvFile(".env");
export const pool = new Pool({
  ...connectionOptions(process.env.DATABASE_URL),
  max: serverless ? 3 : 12,
  connectionTimeoutMillis: serverless ? 8000 : 0,
  idleTimeoutMillis: serverless ? 5000 : 10000,
  // No Supavisor, o limite é aplicado pela role de runtime.
  statement_timeout: serverless ? undefined : 10000,
});
if (serverless) attachDatabasePool(pool);
pool.on("error", () =>
  console.error(JSON.stringify({ event: "database.connection_lost" })),
);
export async function requireRestrictedRole() {
  const r = (
    await pool.query(
      `select rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,
          current_database() as database,current_schema() as schema,current_user as role,
          has_schema_privilege(current_schema(),'CREATE') as creates,
          exists(select from pg_roles inherited
            where inherited.rolname<>current_user and pg_has_role(current_user,inherited.oid,'MEMBER')
          ) as inherited_roles,
          exists(select from pg_namespace where nspname='syswork'
            and has_schema_privilege(oid,'USAGE')) as legacy
       from pg_roles where rolname=current_user`,
    )
  ).rows[0];
  if (serverless && (!r || !validDeployment(r, process.env)))
    throw Error("Papel ou schema inesperado no banco do Syswork.");
  if (!r || r.rolsuper || r.rolbypassrls || r.rolcreaterole || r.rolcreatedb || r.rolreplication || r.creates || r.inherited_roles)
    throw Error("DATABASE_URL deve usar uma role restrita por RLS.");
}
export type Db = PoolClient;
export type Scope = {
  tenant: string;
  branch: string;
  actor: string;
  role: string;
};
export async function transaction<T>(fn: (db: Db) => Promise<T>, connection = pool) {
  const db = await connection.connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
export async function setScope(db: Db, s: Pick<Scope, "tenant" | "branch">) {
  await db.query(
    "select set_config('app.tenant',$1,true),set_config('app.branch',$2,true)",
    [s.tenant, s.branch],
  );
}
