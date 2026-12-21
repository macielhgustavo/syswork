import { Client } from "pg";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
if (existsSync(".env")) process.loadEnvFile(".env");
async function main() {
  const db = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await db.connect();
  try {
    await db.query("select pg_advisory_lock(420521)");
    await db.query(
      "create table if not exists schema_versions(name text primary key,digest text not null,applied_at timestamptz not null default now())",
    );
    if (!/^[a-zA-Z0-9_-]{24,128}$/.test(process.env.APP_DB_PASSWORD || ""))
      throw Error("APP_DB_PASSWORD exige 24–128 caracteres seguros.");
    if (
      !(
        await db.query("select 1 from pg_roles where rolname='syswork_runtime'")
      ).rowCount
    )
      await db.query(
        "create role syswork_runtime login nosuperuser nobypassrls password '" +
          process.env.APP_DB_PASSWORD +
          "'",
      );
    if (
      !(await db.query("select from pg_roles where rolname='syswork_identity'"))
        .rowCount
    ) {
      const url = new URL(
        process.env.IDENTITY_DATABASE_URL || "postgres://invalid",
      );
      if (
        process.env.APP_MODE !== "demo" ||
        url.hostname !== "127.0.0.1" ||
        new URL(process.env.DATABASE_ADMIN_URL!).hostname !== url.hostname ||
        url.username !== "syswork_identity" ||
        !/^[a-f0-9]{48}$/.test(url.password)
      )
        throw Error(
          "Provisione syswork_identity. Na demo local execute node scripts/identity-env.mjs.",
        );
      await db.query(
        `create role syswork_identity login noinherit nosuperuser nobypassrls nocreatedb nocreaterole password '${url.password}'`,
      );
    }
    for (const name of readdirSync("packages/db/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      const sql = readFileSync("packages/db/migrations/" + name, "utf8"),
        digest = createHash("sha256").update(sql).digest("hex");
      const old = (
        await db.query("select digest from schema_versions where name=$1", [
          name,
        ])
      ).rows[0];
      if (old) {
        if (old.digest !== digest)
          throw Error("Migration já aplicada foi modificada: " + name);
        continue;
      }
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query(
          "insert into schema_versions(name,digest) values($1,$2)",
          [name, digest],
        );
        await db.query("COMMIT");
      } catch (e) {
        await db.query("ROLLBACK");
        throw e;
      }
      console.log("Aplicada", name);
    }
  } finally {
    await db.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
