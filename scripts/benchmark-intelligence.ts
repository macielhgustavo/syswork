// PostgreSQL local descartável já migrado e semeado. A carga inteira é revertida.
import { Client } from "pg";
import { analyse } from "../apps/api/src/intelligence";
import { setScope, type Db, pool } from "../packages/db";
import assert from "node:assert/strict";
async function main() {
  const url = new URL(process.env.DATABASE_ADMIN_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(process.env.APP_MODE, "demo");
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query("begin");
    const a = (
      await db.query(
        "select m.*,o.segment,b.name unit from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch where m.role='gestor_frota' and o.slug='rotaazul'",
      )
    ).rows[0];
    await setScope(db as Db, a);
    await db.query("select set_config('app.actor',$1,true)", [a.actor]);
    const existing = Number(
      (
        await db.query("select count(*) from vehicles where branch=$1", [
          a.branch,
        ])
      ).rows[0].count,
    );
    let previous = existing;
    for (const size of [50, 500, 5000]) {
      await db.query(
        `with added as (insert into vehicles(ownership,plate,model,kind,axle_layout,odometer_km)
 select 'propria','SWT'||lpad(n::text,4,'0'),'Sintético '||(n%10),'cavalo','cavalo_6x2',12000 from generate_series($1::int,$2::int) n returning id)
 insert into odometer_readings(vehicle,actor,source,km,at) select id,$3,'manual',n*1000,now()-(12-n)*interval '1 day' from added cross join generate_series(1,12)n`,
        [previous + 1, size, a.actor],
      );
      await db.query(
        "analyze vehicles; analyze odometer_readings;set local statement_timeout=10000; set local role syswork_runtime",
      );
      const [from, to] = (
        await db.query(
          "select (current_date-30)::text a,(current_date+1)::text b",
        )
      ).rows.map((r) => [r.a, r.b])[0];
      const count = await db.query("select count(*) from odometer_readings");
      for (const group of ["plate", "model"] as const) {
        const times = [];
        for (let i = 0; i < 6; i++) {
          const start = performance.now();
          const r = await analyse(db as Db, a, {
            from,
            to,
            report: "fleet",
            page: 0,
            group,
          });
          times.push(Math.round((performance.now() - start) * 10) / 10);
          if (group === "plate") assert.equal(r.total, size);
        }
        console.log(
          JSON.stringify({ size, readings: count.rows[0].count, group, times }),
        );
      }
      await db.query("reset role");
      previous = size;
    }
  } finally {
    await db.query("rollback");
    await db.end();
    await pool.end();
  }
}
void main();
