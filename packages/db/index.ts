import { existsSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
if (!process.env.SYSWORK_MANAGED_ENV && existsSync(".env"))
  process.loadEnvFile(".env");
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
  statement_timeout: 10000,
});
pool.on("error", () =>
  console.error(JSON.stringify({ event: "database.connection_lost" })),
);
export async function requireRestrictedRole() {
  const r = (
    await pool.query(
      "select rolsuper,rolbypassrls from pg_roles where rolname=current_user",
    )
  ).rows[0];
  if (!r || r.rolsuper || r.rolbypassrls)
    throw Error("DATABASE_URL deve usar uma role restrita por RLS.");
}
export type Db = PoolClient;
export type Scope = {
  tenant: string;
  branch: string;
  actor: string;
  role: string;
};
export async function transaction<T>(fn: (db: Db) => Promise<T>) {
  const db = await pool.connect();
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
