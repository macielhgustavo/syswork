import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { Client } from "pg";
import { pool } from "../packages/db";

const url = process.env.API_URL!,
  admin = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
let owner = "", manager = "", tireman = "", driver = "", finance = "", other = "", shop = "";
let model = "", size = "";

async function request(cookie: string, path: string, method = "GET", body?: unknown) {
  return fetch(url + path, {
    method,
    headers: { cookie, "x-syswork-request": "1", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function ok(cookie: string, path: string, method = "GET", body?: unknown) {
  const r = await request(cookie, path, method, body);
  const v = await r.json();
  assert.ok(r.ok, method + " " + path + " " + JSON.stringify(v));
  return v;
}
async function fail(cookie: string, path: string, status: number, method = "GET", body?: unknown, code?: string) {
  const r = await request(cookie, path, method, body);
  const v = await r.json();
  assert.equal(r.status, status, method + " " + path + " " + JSON.stringify(v));
  if (code) assert.equal(v.code, code);
  return v;
}
async function login(email: string) {
  const r = await request("", "login", "POST", { email, password: process.env.DEMO_PASSWORD });
  assert.equal(r.status, 201, email);
  return r.headers.get("set-cookie")!.split(";")[0];
}

const newVehicle = (plate: string, km: number | null = 100000, layout = "cavalo_6x2", kind = "cavalo") => ({
  mutationId: id(), plate, kind, axleLayout: layout, spares: 1, odometerKm: km, brand: "Teste", model: "Teste", year: 2022,
});
const newTire = (fire: string, cost = 220000) => ({
  mutationId: id(), fireNumber: fire, model, size, dot: "1123", life: 0, costCents: cost,
});
const move = (baseVersion: number, type: string, extra: Record<string, unknown> = {}) => ({
  mutationId: id(), baseVersion, type, ...extra,
});
async function mk(cookie: string, fire: string) {
  return ok(cookie, "frota/tires", "POST", newTire(fire));
}

before(async () => {
  await admin.connect();
  owner = await login("admin@rotaazul.example");
  manager = await login("gestor@rotaazul.example");
  tireman = await login("borracheiro@rotaazul.example");
  driver = await login("motorista@rotaazul.example");
  finance = await login("financeiro@rotaazul.example");
  other = await login("gestor@cargasul.example");
  shop = await login("admin@aurora.example");
  const catalog = await ok(manager, "frota/catalog");
  model = catalog.models[0].id;
  size = catalog.sizes[0].id;
});
after(async () => {
  await admin.end();
  await pool.end();
});

test("F1: oficina não acessa frota e convites respeitam o segmento", async () => {
  await fail(shop, "frota/vehicles", 403, "GET", undefined, "SEGMENTO");
  await fail(shop, "invitations", 422, "POST", { email: "x@example.invalid", role: "borracheiro" });
  await fail(owner, "invitations", 422, "POST", { email: "x@example.invalid", role: "tecnico" });
  await ok(owner, "invitations", "POST", { email: "novo@example.invalid", role: "borracheiro" });
  assert.equal((await ok(manager, "me")).segment, "transportadora");
});

test("F1: RBAC — borracheiro movimenta mas não cadastra; motorista não acessa; financeiro só lê", async () => {
  const seeded = (await ok(manager, "frota/tires?q=TX-0201")).rows[0];
  await fail(tireman, "frota/vehicles", 403, "POST", newVehicle("QXA1B11"));
  await fail(tireman, "frota/tires", 403, "POST", newTire("RBAC-1"));
  await fail(tireman, "frota/catalog/brands", 403, "POST", { name: "Marca X" });
  await fail(driver, "frota/vehicles", 403);
  await fail(driver, "frota/tires", 403);
  await ok(finance, "frota/tires");
  await fail(finance, "frota/tires/" + seeded.id + "/movements", 403, "POST", move(seeded.version, "descarte", { reason: "x" }));
  await fail(finance, "frota/tires/" + seeded.id + "/inspections", 403, "POST", {
    mutationId: id(), grooveExt: 80, grooveCenter: 80, grooveInt: 80, pressurePsi: 100,
  });
  const read = await ok(tireman, "frota/tires/" + seeded.id);
  assert.equal(read.tire.status, "estoque");
});

test("F1: montar, aferir, retirar e recapar — CPK por pneu e por vida", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A88", 100000));
  const t = await mk(manager, "CPK-1");
  let version = (
    await ok(tireman, "frota/tires/" + t.id + "/movements", "POST", move(t.version, "montagem", { vehicle: v.id, position: "2DI", odometerKm: 100000 }))
  ).version;
  const insp = await ok(tireman, "frota/tires/" + t.id + "/inspections", "POST", {
    mutationId: id(), grooveExt: 18, grooveCenter: 14, grooveInt: 20, pressurePsi: 98,
  });
  assert.deepEqual([insp.minGroove, insp.belowLegal, insp.level], [14, true, "critico"]);
  const map = await ok(manager, "frota/vehicles/" + v.id);
  const slot = map.positions.find((p: any) => p.code === "2DI");
  assert.equal(slot.tire.fire_number, "CPK-1");
  assert.equal(slot.tire.level, "critico");
  assert.equal(map.positions.find((p: any) => p.code === "1E").tire, null);
  assert.equal(map.positions.length, 11);

  version = (await ok(tireman, "frota/tires/" + t.id + "/movements", "POST", move(version, "retirada", { odometerKm: 145000 }))).version;
  let d = await ok(manager, "frota/tires/" + t.id);
  assert.deepEqual([d.tire.km, d.tire.cost, d.tire.cpk, d.tire.status], [45000, 220000, 4889, "estoque"]);

  version = (await ok(manager, "frota/tires/" + t.id + "/movements", "POST", move(version, "envio_recapagem"))).version;
  await ok(manager, "frota/tires/" + t.id + "/movements", "POST", move(version, "retorno_recapagem", { costCents: 65000 }));
  d = await ok(manager, "frota/tires/" + t.id);
  assert.deepEqual([d.tire.life, d.tire.cost, d.tire.cpk, d.lives.length], [1, 285000, 6333, 2]);
  assert.equal(d.lives[0].cpk, 4889);
  assert.equal(d.lives[1].cpk, null);
  assert.equal(d.tire.min_groove, null, "a nova vida não herda sulco da vida anterior");
  assert.equal(d.tire.level, null);
  assert.equal(d.tire.inspected_at, null);
  assert.ok(d.inspections.some((i: any) => i.life === 0), "histórico anterior preservado");
  assert.equal(map.vehicle.odometer_km, 100000);
  assert.equal((await ok(manager, "frota/vehicles/" + v.id)).vehicle.odometer_km, 145000);
});

test("F1: pneu montado conta o km do período em andamento no CPK", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A89", 10000));
  const t = await mk(manager, "CPK-2");
  await ok(tireman, "frota/tires/" + t.id + "/movements", "POST", move(t.version, "montagem", { vehicle: v.id, position: "1E", odometerKm: 10000 }));
  await ok(tireman, "frota/vehicles/" + v.id + "/odometer", "POST", { mutationId: id(), km: 30000 });
  const d = await ok(manager, "frota/tires/" + t.id);
  assert.deepEqual([d.tire.km, d.tire.cpk], [20000, 11000]);
  await fail(tireman, "frota/vehicles/" + v.id + "/odometer", 422, "POST", { mutationId: id(), km: 29999 });
});

test("F1: regras de movimentação rejeitam estados e dados inválidos", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A90", 50000));
  const a = await mk(manager, "REG-A"),
    b = await mk(manager, "REG-B");
  const url = (t: string) => "frota/tires/" + t + "/movements";
  await ok(tireman, url(a.id), "POST", move(a.version, "montagem", { vehicle: v.id, position: "1E", odometerKm: 50000 }));
  await fail(tireman, url(b.id), 409, "POST", move(b.version, "montagem", { vehicle: v.id, position: "1E", odometerKm: 50000 }), "OCUPADA");
  await fail(tireman, url(b.id), 422, "POST", move(b.version, "montagem", { vehicle: v.id, position: "9ZZ", odometerKm: 50000 }));
  await fail(tireman, url(b.id), 422, "POST", move(b.version, "montagem", { vehicle: v.id, position: "1D", odometerKm: 49000 }));
  await fail(tireman, url(b.id), 422, "POST", move(b.version, "retirada", { odometerKm: 60000 }));
  await fail(manager, url(a.id), 422, "POST", move(2, "descarte", { reason: "ainda montado" }));
  await fail(manager, url(a.id), 409, "POST", move(1, "rodizio", { position: "1D" }), "CONFLITO");
  await fail(manager, url(b.id), 422, "POST", move(b.version, "descarte"));
  await fail(manager, url(b.id), 422, "POST", { ...move(b.version, "descarte", { reason: "x" }), extra: 1 });
  const r = await ok(tireman, url(a.id), "POST", move(2, "rodizio", { position: "1D" }));
  assert.equal(r.version, 3);
  assert.equal((await ok(manager, "frota/tires/" + a.id)).tire.position, "1D");
  await fail(tireman, url(a.id), 422, "POST", move(3, "retirada", { odometerKm: 49999 }));
  await ok(manager, url(b.id), "POST", move(b.version, "conserto", { costCents: 8000 }));
  assert.equal((await ok(manager, "frota/tires/" + b.id)).tire.cost, 228000);
  await ok(manager, url(b.id), "POST", move(2, "descarte", { reason: "Corte lateral" }));
  await fail(manager, url(b.id), 422, "POST", move(3, "montagem", { vehicle: v.id, position: "1D", odometerKm: 50000 }));
  await fail(tireman, "frota/tires/" + b.id + "/inspections", 422, "POST", {
    mutationId: id(), grooveExt: 80, grooveCenter: 80, grooveInt: 80, pressurePsi: 100,
  });
  await fail(manager, "frota/tires", 409, "POST", newTire("REG-A"), "DUPLICADO");
  await fail(manager, "frota/tires", 422, "POST", { ...newTire("REG-C"), dot: "9924" });
  await fail(manager, "frota/vehicles", 422, "POST", newVehicle("QXZ9A91", 1, "carreta_2e", "cavalo"));
  await fail(manager, "frota/vehicles", 422, "POST", newVehicle("1234567", 1));
});

test("F1: mesmo mutationId não duplica e concorrência sobre o mesmo pneu gera conflito", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A92", 70000));
  const t = await mk(manager, "IDEM-1");
  const body = move(t.version, "montagem", { vehicle: v.id, position: "2EE", odometerKm: 70000 });
  const [x, y] = await Promise.all([
    ok(tireman, "frota/tires/" + t.id + "/movements", "POST", body),
    ok(tireman, "frota/tires/" + t.id + "/movements", "POST", body),
  ]);
  assert.deepEqual(x, y);
  assert.equal((await ok(manager, "frota/tires/" + t.id)).movements.filter((m: any) => m.type === "montagem").length, 1);
  await fail(tireman, "frota/tires/" + t.id + "/movements", 409, "POST", { ...body, position: "2EI" }, "CONFLITO");

  const results = await Promise.all(
    [id(), id()].map((mutationId) =>
      request(tireman, "frota/tires/" + t.id + "/movements", "POST", { ...body, mutationId, type: "retirada", position: undefined, vehicle: undefined, baseVersion: 2, odometerKm: 71000 }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});

test("F1: isolamento entre empresas — API e banco", async () => {
  const mine = (await ok(manager, "frota/tires?q=TX-0101")).rows[0];
  const veh = (await ok(manager, "frota/vehicles")).rows[0];
  const theirs = (await ok(other, "frota/tires?q=TX-0101")).rows[0];
  assert.notEqual(mine.id, theirs.id);
  const mineIds = new Set((await ok(manager, "frota/tires")).rows.map((r: any) => r.id));
  for (const r of (await ok(other, "frota/tires")).rows) assert.ok(!mineIds.has(r.id));
  await fail(other, "frota/tires/" + mine.id, 404);
  await fail(other, "frota/vehicles/" + veh.id, 404);
  await fail(other, "frota/tires/" + mine.id + "/movements", 404, "POST", move(mine.version, "descarte", { reason: "x" }));
  await fail(other, "frota/tires/" + mine.id + "/inspections", 404, "POST", {
    mutationId: id(), grooveExt: 80, grooveCenter: 80, grooveInt: 80, pressurePsi: 100,
  });
  const free = (await ok(other, "frota/tires?q=TX-0201")).rows[0];
  await fail(other, "frota/tires/" + free.id + "/movements", 422, "POST", move(free.version, "montagem", { vehicle: veh.id, position: "1E", odometerKm: 999999 }));
  await ok(other, "frota/tires", "POST", newTire("CPK-1"));
  const direct = await pool.query("select (select count(*) from tires)::int t,(select count(*) from vehicles where ownership='propria')::int v,(select count(*) from tire_movements)::int m,(select count(*) from tire_inspections)::int i");
  assert.deepEqual(direct.rows[0], { t: 0, v: 0, m: 0, i: 0 });
});

test("F1: catálogo comum, auditoria e consentimento", async () => {
  const brand = await ok(manager, "frota/catalog/brands", "POST", { name: "Marca Teste Catálogo" });
  await fail(manager, "frota/catalog/brands", 409, "POST", { name: "marca teste catálogo" }, "DUPLICADO");
  await ok(manager, "frota/catalog/models", "POST", { brand: brand.id, name: "Modelo T1" });
  await fail(manager, "frota/catalog/sizes", 422, "POST", { name: "ABC" });
  const audited = await admin.query(
    "select action,count(*)::int n from audit where action like 'pneu.%' or action like 'veiculo.%' group by action",
  );
  const seen = Object.fromEntries(audited.rows.map((r) => [r.action, r.n]));
  for (const a of ["pneu.criado", "pneu.montagem", "pneu.retirada", "pneu.aferido", "veiculo.criado"])
    assert.ok(seen[a] > 0, a);
  const consent = await admin.query("select count(*)::int n from benchmark_consents");
  assert.equal(consent.rows[0].n, 0, "nenhum dado entra no benchmark sem consentimento");
});

test("F1: estepe não acumula km e rodízio preserva somente rodagem", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A93", 10000));
  const t = await mk(manager, "ESTEPE-1");
  const endpoint = "frota/tires/" + t.id;
  const movement = endpoint + "/movements";
  let version = (await ok(tireman, movement, "POST", move(t.version, "montagem", { vehicle: v.id, position: "E1", odometerKm: 10000 }))).version;
  await ok(tireman, "frota/vehicles/" + v.id + "/odometer", "POST", { mutationId: id(), km: 20000 });
  let d = await ok(manager, endpoint);
  assert.deepEqual([d.tire.km, d.tire.cpk], [0, null]);
  version = (await ok(tireman, movement, "POST", move(version, "rodizio", { position: "1E" }))).version;
  await ok(tireman, "frota/vehicles/" + v.id + "/odometer", "POST", { mutationId: id(), km: 25000 });
  d = await ok(manager, endpoint);
  assert.equal(d.tire.km, 5000);
  version = (await ok(tireman, movement, "POST", move(version, "rodizio", { position: "E1", odometerKm: 26000 }))).version;
  await ok(tireman, "frota/vehicles/" + v.id + "/odometer", "POST", { mutationId: id(), km: 30000 });
  d = await ok(manager, endpoint);
  assert.deepEqual([d.tire.km, d.lives[0].km], [6000, 6000]);
  await ok(tireman, movement, "POST", move(version, "retirada", { odometerKm: 31000 }));
  d = await ok(manager, endpoint);
  assert.deepEqual([d.tire.km, d.lives[0].km], [6000, 6000]);
  assert.equal(d.movements.find((m: any) => m.type === "retirada").km_run, 0);
});

test("F1: classificação de sulco usa a mesma política em todas as consultas", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("QXZ9A94", 10000));
  const t = await mk(manager, "SULCO-1");
  const endpoint = "frota/tires/" + t.id;
  await ok(tireman, endpoint + "/movements", "POST", move(t.version, "montagem", { vehicle: v.id, position: "1E", odometerKm: 10000 }));
  const scope = (await admin.query("select tenant,branch from tires where id=$1", [t.id])).rows[0];
  assert.ok(scope, "pneu de teste deve existir");
  const keys = [scope.tenant, scope.branch];
  const policy = await admin.query("select tire_warn_groove from policies where tenant=$1 and branch=$2", keys);
  await admin.query("insert into policies(tenant,branch,tire_warn_groove) values($1,$2,70) on conflict(tenant,branch) do update set tire_warn_groove=excluded.tire_warn_groove", keys);
  try {
    for (const [groove, expected] of [[15, "critico"], [16, "atencao"], [60, "atencao"], [70, "ok"]] as const) {
      const result = await ok(tireman, endpoint + "/inspections", "POST", { mutationId: id(), grooveExt: groove, grooveCenter: 80, grooveInt: 80, pressurePsi: 100 });
      assert.equal(result.level, expected);
      assert.equal((await ok(manager, endpoint)).tire.level, expected);
      assert.equal((await ok(manager, "frota/tires?q=SULCO-1")).rows[0].level, expected);
      assert.equal((await ok(manager, "frota/vehicles/" + v.id)).positions.find((p: any) => p.code === "1E").tire.level, expected);
    }
  } finally {
    if (policy.rowCount)
      await admin.query("update policies set tire_warn_groove=$3 where tenant=$1 and branch=$2", [...keys, policy.rows[0].tire_warn_groove]);
    else
      await admin.query("delete from policies where tenant=$1 and branch=$2", keys);
  }
});
