// Somente em clone local efêmero. O processo descarta o banco inteiro ao terminar.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { analyse } from "../apps/api/src/intelligence";
import { pool, setScope, type Db } from "../packages/db";

async function main() {
  const base = new URL(process.env.DATABASE_ADMIN_URL!);
  assert.equal(base.hostname, "127.0.0.1");
  assert.equal(base.pathname, "/syswork");
  assert.equal(process.env.APP_MODE, "demo");
  const clone = "sw_load_" + randomUUID().replaceAll("-", "");
  const connect = async (name: string) => {
    const db = new Client({ connectionString: new URL("/" + name, base).href });
    await db.connect();
    return db;
  };
  const admin = await connect("postgres");
  const clients: Client[] = [];
  try {
    await admin.query("create database " + clone + " template syswork");
    for (let i = 0; i < 5; i++) clients.push(await connect(clone));
    const [writer, ...workers] = clients;
    const a = (
      await writer.query(
        "select m.*,o.segment,b.name unit from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch where m.role='gestor_frota' and o.slug='rotaazul'",
      )
    ).rows[0];
    const { lo, hi } = (
      await writer.query(
        "select (current_date-30)::text lo,(current_date+1)::text hi",
      )
    ).rows[0];
    let count = Number(
      (
        await writer.query("select count(*) from vehicles where branch=$1", [
          a.branch,
        ])
      ).rows[0].count,
    );
    for (const size of [50, 500, 5000]) {
      await writer.query(
        `with added as (insert into vehicles(tenant,branch,ownership,plate,model,kind,axle_layout,odometer_km)
      select $1,$2,'propria','BCO'||lpad(n::text,4,'0'),'Demo '||(n%10),'cavalo','cavalo_6x2',12000 from generate_series($3::int,$4::int)n returning id)
      insert into odometer_readings(tenant,branch,vehicle,actor,source,km,at)
      select $1,$2,id,$5,'manual',n*1000,now()-(12-n)*interval '1 day' from added cross join generate_series(1,12)n`,
        [a.tenant, a.branch, count + 1, size, a.actor],
      );
      count = size;
      await writer.query("analyze vehicles;analyze odometer_readings");
      const readings = (
        await writer.query(
          "select count(*) from odometer_readings where branch=$1",
          [a.branch],
        )
      ).rows[0].count;
      const times: number[] = [];
      for (let i = 0; i < 6; i++) {
        await Promise.all(
          workers.map(async (client) => {
            const start = performance.now();
            await client.query(
              "begin;set local role syswork_runtime;set local statement_timeout=15000",
            );
            const db = client as Db;
            await setScope(db, a);
            await client.query("select set_config('app.actor',$1,true)", [
              a.actor,
            ]);
            const result = await analyse(db, a, {
              from: lo,
              to: hi,
              report: "fleet",
              page: 0,
              group: "plate",
            });
            assert.equal(result.total, size);
            await client.query("rollback");
            if (i) times.push(Math.round(performance.now() - start));
          }),
        );
      }
      times.sort((x, y) => x - y);
      console.log({
        size,
        readings,
        p50: times[9],
        p95: times[18],
        max: times[19],
      });
    }
  } finally {
    await Promise.all(clients.map((c) => c.end()));
    await admin.query("drop database if exists " + clone);
    await admin.end();
    await pool.end();
  }
}
void main();
