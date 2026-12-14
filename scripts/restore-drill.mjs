import pg from "pg";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdtempSync, openSync, closeSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
process.loadEnvFile(".env");
if (process.env.APP_MODE !== "demo")
  throw Error("Ensaio exclusivo para o Compose demonstrativo.");
const u = new URL(process.env.DATABASE_ADMIN_URL);
if (u.hostname !== "127.0.0.1" || u.pathname !== "/syswork")
  throw Error("Use o Compose local.");
const suffix = randomUUID().replaceAll("-", ""),
  src = "sw_drill_src_" + suffix,
  dst = "sw_drill_dst_" + suffix,
  dir = mkdtempSync(path.join(tmpdir(), "syswork-drill-")),
  file = path.join(dir, "private.dump");
const docker = (args, options = {}) =>
  execFileSync("docker", ["compose", "exec", "-T", "db", ...args], options);
const owner = new pg.Client({ connectionString: u.href });
await owner.connect();
const created = [];
const connect = async (name) => {
  const address = new URL(u);
  address.pathname = "/" + name;
  const conn = new pg.Client({ connectionString: address.href });
  await conn.connect();
  return conn;
};
async function fingerprint(db) {
  const out = {};
  for (const table of [
    "organizations",
    "branches",
    "accounts",
    "memberships",
    "sessions",
    "invitations",
    "login_limits",
    "customers",
    "contacts",
    "fleets",
    "policies",
    "service_prices",
    "counters",
    "excel_configuration",
    "excel_mock",
    "vehicles",
    "services",
    "orders",
    "items",
    "events",
    "payments",
    "attachments",
    "revisions",
    "receipts",
    "outbox",
    "audit",
    "tire_brands",
    "tire_models",
    "tire_sizes",
    "retreaders",
    "tires",
    "tire_lives",
    "tire_movements",
    "tire_cost_decisions",
    "fleet_conflicts",
    "tire_inspections",
    "odometer_readings",
    "benchmark_consents",
    "schema_versions",
  ]) {
    const key =
      table === "sessions"
        ? "token"
        : table === "login_limits"
          ? "key"
          : ["policies", "counters", "excel_configuration"].includes(table)
            ? "tenant,branch"
            : table === "excel_mock"
              ? "tenant,branch,external_id"
              : table === "schema_versions"
                ? "name"
                : table === "receipts"
                  ? "tenant,branch,actor,id"
                  : table === "tire_lives"
                    ? "tenant,tire,life"
                    : "id";
    const rows = (
      await db.query(
        "select row_to_json(t)::text record from (select * from " +
          table +
          " order by " +
          key +
          ") t",
      )
    ).rows;
    const digest = createHash("sha256");
    for (const row of rows) digest.update(row.record + "\n");
    out[table] = { rows: rows.length, sha256: digest.digest("hex") };
  }
  return out;
}
try {
  // Snapshot the demo without interfering with active sessions. Add one synthetic photo only to the isolated source.
  for (const n of [src, dst]) {
    await owner.query("create database " + n);
    created.push(n);
  }
  const first = openSync(file, "wx", 0o600);
  try {
    docker(["pg_dump", "-U", "syswork_owner", "-Fc", "syswork"], {
      stdio: ["ignore", first, "inherit"],
    });
  } finally {
    closeSync(first);
  }
  function restore(name) {
    const input = openSync(file, "r");
    try {
      docker(
        [
          "pg_restore",
          "--exit-on-error",
          "--single-transaction",
          "-U",
          "syswork_owner",
          "-d",
          name,
        ],
        { stdio: [input, "ignore", "inherit"] },
      );
    } finally {
      closeSync(input);
    }
  }
  restore(src);
  const source = await connect(src);
  let original;
  try {
    const o = (
      await source.query(
        "select tenant,branch,id,assignee from orders where assignee is not null limit 1",
      )
    ).rows[0];
    if (!o) throw Error("Execute o seed demonstrativo.");
    const bytes = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "#5787a0" },
    })
      .jpeg()
      .toBuffer();
    await source.query(
      "insert into attachments(tenant,branch,order_id,actor,digest,bytes) values($1,$2,$3,$4,$5,$6)",
      [
        o.tenant,
        o.branch,
        o.id,
        o.assignee,
        createHash("sha256").update(bytes).digest("hex"),
        bytes,
      ],
    );
    original = await fingerprint(source);
  } finally {
    await source.end();
  }
  const fd = openSync(file, "w", 0o600);
  try {
    docker(["pg_dump", "-U", "syswork_owner", "-Fc", src], {
      stdio: ["ignore", fd, "inherit"],
    });
  } finally {
    closeSync(fd);
  }
  const began = Date.now();
  restore(dst);
  const restored = await connect(dst);
  try {
    const actual = await fingerprint(restored);
    if (JSON.stringify(original) !== JSON.stringify(actual))
      throw Error("Reconciliação divergente.");
    const bad = (
      await restored.query(
        "select count(*)::int n from orders o where o.subtotal<>(select coalesce(sum(i.amount),0) from items i where i.order_id=o.id)",
      )
    ).rows[0].n;
    if (bad) throw Error("Subtotal divergente.");
    const lives = (
      await restored.query(
        "select count(*)::int n from tires t where t.life<>(select max(l.life) from tire_lives l where l.tire=t.id)",
      )
    ).rows[0].n;
    if (lives) throw Error("Vida do pneu divergente das vidas registradas.");
    console.log(
      JSON.stringify(
        {
          result: "restaurado",
          restoreAndVerifyMs: Date.now() - began,
          tables: Object.fromEntries(
            Object.entries(actual).map(([k, v]) => [k, v.rows]),
          ),
        },
        null,
        2,
      ),
    );
  } finally {
    await restored.end();
  }
} finally {
  for (const n of created)
    await owner.query("drop database " + n + " with (force)");
  await owner.end();
  rmSync(dir, { recursive: true, force: true });
}
