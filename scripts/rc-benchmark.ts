import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { analyse } from "../apps/api/src/intelligence";
import { pool, setScope, type Db } from "../packages/db";

const round = (n: number) => Math.round(n * 100) / 100;
function summary(values: number[]) {
  values.sort((x, y) => x - y);
  const percentile = (p: number) =>
    round(values[Math.ceil(values.length * p) - 1]);
  return {
    n: values.length,
    p50: values.length ? percentile(0.5) : null,
    p95: values.length >= 20 ? percentile(0.95) : null,
    p99: values.length >= 100 ? percentile(0.99) : null,
    max: values.length ? percentile(1) : null,
  };
}
async function main() {
  const base = new URL(process.env.DATABASE_ADMIN_URL!);
  assert.equal(process.env.APP_MODE, "demo");
  assert.equal(base.hostname, "127.0.0.1");
  assert.equal(base.search, "");
  assert.equal(base.pathname, "/syswork");
  const clone = "sw_rc_" + randomUUID().replaceAll("-", "");
  const connect = async (name: string) => {
    const client = new Client({
      connectionString: new URL("/" + name, base).href,
    });
    await client.connect();
    return client;
  };
  const owner = await connect("postgres"),
    clients: Client[] = [];
  let created = false;
  try {
    await owner.query("create database " + clone + " template syswork");
    created = true;
    for (let i = 0; i < 5; i++) clients.push(await connect(clone));
    const [setup, ...workers] = clients;
    const a = (
      await setup.query(`select m.*,o.segment,o.name org,b.name unit,f.actor reviewer,(current_date-30)::text lo,(current_date+1)::text hi
 from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch
 join memberships f on f.tenant=m.tenant and f.branch=m.branch and f.role='financeiro'
 where m.role='gestor_frota' and o.slug='rotaazul' and o.name='Transportes Rota Azul · Demo' and b.name='Filial Campinas'`)
    ).rows[0];
    assert(a, "Seed sintético obrigatório");
    let previous = Number(
      (
        await setup.query("select count(*) from vehicles where branch=$1", [
          a.branch,
        ])
      ).rows[0].count,
    );
    assert.equal(previous, 3, "Use o seed novo");
    console.log(
      JSON.stringify({
        node: process.version,
        postgres: (await setup.query("show server_version")).rows[0]
          .server_version,
      }),
    );
    for (const size of [50, 500, 5000]) {
      await setup.query("begin");
      await setScope(setup as Db, a);
      await setup.query(
        "select set_config('app.actor',$1,true),set_config('rc.reviewer',$2,true)",
        [a.actor, a.reviewer],
      );
      await setup.query(
        `create temp table batch on commit drop as
 select n,'BRC'||lpad(n::text,4,'0') plate,gen_random_uuid() vehicle,gen_random_uuid() driver,gen_random_uuid() duty from generate_series($1::int,$2::int)n`,
        [previous + 1, size],
      );
      await setup.query(readFileSync("scripts/rc-history.sql", "utf8"));
      assert.equal(
        (await setup.query("select count(*)::int n from wheels")).rows[0].n,
        6 * (size - previous),
      );
      await setup.query("commit");
      previous = size;
      await setup.query("analyze");
      const initial = await setup.query(
        "select id,odometer_km from vehicles where branch=$1 and plate='BRC0004'",
        [a.branch],
      );
      const truck = initial.rows[0];
      const reads: number[] = [],
        writes: number[] = [],
        locks: number[] = [];
      const errors: Record<string, number> = {};
      let queries = 0,
        slow = 0,
        longest = 0,
        peak = 0;
      const rounds = size === 50 ? 50 : size === 500 ? 10 : 3;
      let start = 0;
      for (let i = 0; i <= rounds; i++) {
        if (i === 1) start = performance.now();
        await Promise.all(
          workers.map(async (client, index) => {
            const write = index >= 2;
            const query = async (...args: any[]) => {
              const t = performance.now();
              try {
                return await (client.query as any)(...args);
              } finally {
                if (i) {
                  queries++;
                  const ms = performance.now() - t;
                  if (ms >= 100) slow++;
                  longest = Math.max(longest, ms);
                }
              }
            };
            const db = { query } as Db;
            const t = performance.now();
            try {
              await query(
                "begin;set local role syswork_runtime;set local statement_timeout=10000",
              );
              await setScope(db, a);
              await query("select set_config('app.actor',$1,true)", [a.actor]);
              if (write) {
                const lockStart = performance.now();
                const row = await query(
                  "select id from vehicles where id=$1 for update",
                  [truck.id],
                );
                assert.equal(row.rowCount, 1);
                if (i) locks.push(performance.now() - lockStart);
                const result = await query(
                  `with v as (update vehicles set odometer_km=odometer_km+1,version=version+1 where id=$1 returning id,odometer_km)
 insert into odometer_readings(vehicle,km,source,actor) select id,odometer_km,'manual',$2 from v`,
                  [truck.id, a.actor],
                );
                assert.equal(result.rowCount, 1);
              } else {
                const report = await analyse(db, a, {
                  from: a.lo,
                  to: a.hi,
                  report: "fleet",
                  page: 0,
                  group: "plate",
                });
                assert.equal(report.total, size);
              }
              await query(i ? "commit" : "rollback");
              if (i) (write ? writes : reads).push(performance.now() - t);
            } catch (e) {
              await query("rollback");
              if (!i) throw e;
              const key =
                (write ? "write/" : "read/") +
                ((e as { code?: string }).code ?? "unknown");
              errors[key] = (errors[key] ?? 0) + 1;
            } finally {
              peak = Math.max(peak, process.memoryUsage.rss());
            }
          }),
        );
      }
      const elapsed = performance.now() - start;
      const actual = await setup.query(
        "select odometer_km,(select count(*)::int from odometer_readings where vehicle=$1 and km>$2) increments from vehicles where id=$1",
        [truck.id, truck.odometer_km],
      );
      assert.equal(
        actual.rows[0].odometer_km,
        truck.odometer_km + writes.length,
      );
      assert.equal(actual.rows[0].increments, writes.length);
      console.log(
        JSON.stringify({
          size,
          readMs: summary(reads),
          writeMs: summary(writes),
          lockQueryMs: summary(locks),
          errors,
          errorPct: round(
            (100 * (rounds * 4 - reads.length - writes.length)) / (rounds * 4),
          ),
          opsSec: round(((reads.length + writes.length) * 1000) / elapsed),
          elapsedMs: round(elapsed),
          peakNodeMiB: round(peak / 1048576),
          queries,
          slow100ms: slow,
          longestQueryMs: round(longest),
        }),
      );
      if (Object.keys(errors).length) process.exitCode = 1;
    }
  } finally {
    await Promise.all(clients.map((c) => c.end()));
    try {
      if (created) await owner.query("drop database " + clone);
    } finally {
      await owner.end();
      await pool.end();
    }
  }
}
void main();
