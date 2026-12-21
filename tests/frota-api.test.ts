import { jornada } from "./jornada";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import readBook from "read-excel-file/node";
import { reports } from "../packages/intelligence/contracts";
import { Client } from "pg";
import { pool, setScope, transaction } from "../packages/db";
import { tireSwapResult } from "../packages/contracts/frota";

const url = process.env.API_URL!,
  admin = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
let owner = "", manager = "", tireman = "", driver = "", finance = "", other = "", otherFinance = "", shop = "";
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
  const t = await ok(cookie, "frota/tires", "POST", newTire(fire));
  // Quem registra não decide o próprio custo quando há outro aprovador na filial.
  if (cookie === manager) await approve(t.id, finance);
  if (cookie === other) await approve(t.id, otherFinance);
  return t;
}
async function approve(tire: string, reviewer = finance) {
  const d = await ok(reviewer, "frota/tires/" + tire);
  const entry = d.movements.find((m: any) => m.cost_state === "pendente");
  assert.ok(entry);
  return ok(reviewer, "frota/costs/" + entry.id + "/decision", "POST", {
    mutationId: id(), decision: "aprovado", note: "Conferência da nota sintética",
  });
}

before(async () => {
  await admin.connect();
  owner = await login("admin@rotaazul.example");
  manager = await login("gestor@rotaazul.example");
  tireman = await login("borracheiro@rotaazul.example");
  driver = await login("motorista@rotaazul.example");
  finance = await login("financeiro@rotaazul.example");
  other = await login("gestor@cargasul.example");
  otherFinance = await login("financeiro@cargasul.example");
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

test("F1.2: custos e CPK só aparecem para perfis autorizados", async () => {
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("GXF1A22"));
  const t = await mk(manager, "ACESSO-CUSTO-1");
  await ok(tireman, "frota/tires/" + t.id + "/movements", "POST",
    move(t.version, "montagem", { vehicle: v.id, position: "1E", odometerKm: 100000 }));
  await ok(tireman, "frota/vehicles/" + v.id + "/odometer", "POST", { mutationId: id(), km: 101000 });

  for (const cookie of [owner, manager, finance, tireman]) {
    const authorized = cookie !== tireman;
    const list = await ok(cookie, "frota/tires?q=ACESSO-CUSTO-1");
    const map = await ok(cookie, "frota/vehicles/" + v.id);
    const detail = await ok(cookie, "frota/tires/" + t.id);
    const mounted = map.positions.find((p: { code: string }) => p.code === "1E").tire;
    for (const row of [list.rows[0], mounted, detail.tire]) {
      assert.equal(row.id, t.id);
      assert.equal(row.km, 1000);
      assert.equal(Object.hasOwn(row, "cost"), authorized);
      assert.equal(Object.hasOwn(row, "cpk"), authorized);
      if (authorized) assert.deepEqual([row.cost, row.cpk], [220000, 220000]);
    }
    assert.equal(Object.hasOwn(detail.lives[0], "costCents"), authorized);
    assert.equal(Object.hasOwn(detail.lives[0], "cpk"), authorized);
    const acquisition = detail.movements.find((m: { type: string }) => m.type === "cadastro");
    assert.ok(acquisition);
    assert.equal(Object.hasOwn(acquisition, "cost_cents"), authorized);
    if (authorized) assert.equal(acquisition.cost_cents, 220000);
  }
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
  await approve(t.id);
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
  await approve(b.id);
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

test("F1: catálogo global recusa escrita direta e publicação exige sessão interna", async () => {
  const denied = (e: unknown) =>
    (e as { code?: string }).code === "42501";
  for (const sql of [
    "insert into tire_brands(name) values('Marca Direta Proibida')",
    "insert into tire_sizes(name) values('315/80 R22.5')",
    "insert into retreaders(name) values('Recapadora Direta Proibida')",
    "insert into tire_models(brand,name) values(gen_random_uuid(),'Modelo Direto Proibido')",
  ])
    await assert.rejects(pool.query(sql), denied, sql);
  await assert.rejects(
    pool.query("select publish_catalog_entry('brands','Marca Sem Sessão')"),
    denied,
  );
  const created = await admin.query(
    `select
      (select count(*)::int from tire_brands where name in ('Marca Direta Proibida','Marca Sem Sessão')) brands,
      (select count(*)::int from tire_sizes where name='315/80 R22.5') sizes,
      (select count(*)::int from retreaders where name='Recapadora Direta Proibida') retreaders,
      (select count(*)::int from tire_models where name='Modelo Direto Proibido') models`,
  );
  assert.deepEqual(created.rows[0], { brands: 0, sizes: 0, retreaders: 0, models: 0 });
  assert.ok((await pool.query("select count(*)::int n from tire_brands")).rows[0].n > 0);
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

const tirePath = (tire: string) => "frota/tires/" + tire;
const movementPath = (tire: string) => tirePath(tire) + "/movements";
const vehiclePath = (vehicle: string) => "frota/vehicles/" + vehicle;
const detail = (tire: string) => ok(manager, tirePath(tire));
const readKm = (vehicle: string, km: number) =>
  ok(tireman, vehiclePath(vehicle) + "/odometer", "POST", { mutationId: id(), km });

let fixture = 0;
async function pair(left = "1E", right = "1D", cookie = manager) {
  const key = String(++fixture).padStart(2, "0");
  const vehicle: string = (await ok(cookie, "frota/vehicles", "POST", {
    ...newVehicle("FRT1A" + key, 10000), spares: 2,
  })).id;
  async function mount(position: string) {
    const tire = await mk(cookie, "F11-" + key + "-" + position);
    const { version } = await ok(cookie, movementPath(tire.id), "POST",
      move(1, "montagem", { vehicle, position, odometerKm: 10000 }));
    return { id: tire.id as string, baseVersion: version as number, position };
  }
  const first = await mount(left), second = await mount(right);
  const body = { mutationId: id(), first, second, odometerKm: 15000 };
  return { vehicle, first, second, body, path: vehiclePath(vehicle) + "/tire-swaps" };
}

type Pair = Awaited<ReturnType<typeof pair>>;
async function assertSwap(p: Pair) {
  const { first, second, vehicle } = p;
  const map = await ok(manager, vehiclePath(vehicle));
  const slots = map.positions.filter((s: any) => s.tire);
  assert.equal(slots.length, 2);
  for (const [t, peer] of [[first, second], [second, first]]) {
    const current = slots.find((s: any) => s.code === peer.position).tire;
    assert.deepEqual([current.id, current.version, current.status], [t.id, 3, "montado"]);
    const d = await detail(t.id);
    assert.deepEqual([d.tire.position, d.tire.km, d.tire.cpk], [peer.position, current.km, current.cpk]);
    assert.deepEqual(d.movements.map((m: any) => m.type), ["rodizio", "montagem", "cadastro"]);
    assert.deepEqual([d.movements[0].from_position, d.movements[0].to_position], [t.position, peer.position]);
  }
  const occupancy = await admin.query(
    "select count(*)::int n,count(distinct position)::int slots from tires where vehicle=$1", [vehicle],
  );
  assert.deepEqual(occupancy.rows[0], { n: 2, slots: 2 });
}

test("F1.1: troca entre eixos mantém período aberto, uma leitura, recibo e auditoria correlacionada", async () => {
  const p = await pair("1E", "2DI");
  const { first, second, vehicle, path, body } = p;
  const [x, y] = await Promise.all([
    ok(tireman, path, "POST", body), ok(tireman, path, "POST", body),
  ]);
  assert.deepEqual(x, y);
  const result = tireSwapResult.parse(x);
  assert.deepEqual(result.first, { id: first.id, version: 3, position: second.position });
  assert.deepEqual(result.second, { id: second.id, version: 3, position: first.position });
  await fail(tireman, path, 409, "POST", { ...body, reason: "outro" }, "CONFLITO");
  await assertSwap(p);
  const audit = await admin.query(
    `select a.resource,a.detail,m.tire,m.km_run from audit a
     join tire_movements m on m.id=(a.detail->>'movement')::uuid
     where a.correlation=$1 and a.action='pneu.rodizio'`, [result.correlationId],
  );
  assert.equal(audit.rowCount, 2);
  for (const [t, peer] of [[first, second], [second, first]]) {
    const row = audit.rows.find((r) => r.resource === t.id);
    assert.deepEqual([row.tire, row.detail.other, row.detail.mutationId, row.km_run],
      [t.id, peer.id, body.mutationId, null]);
    const d = await detail(t.id);
    assert.deepEqual([d.tire.km, d.lives[0].km, d.tire.cpk], [5000, 5000, 44000]);
  }
  assert.equal((await admin.query("select 1 from receipts where id=$1", [body.mutationId])).rowCount, 1);
  assert.equal((await admin.query("select 1 from odometer_readings where vehicle=$1 and km=15000", [vehicle])).rowCount, 1);
  await ok(tireman, movementPath(first.id), "POST", move(3, "retirada", { odometerKm: 18000 }));
  const d = await detail(first.id);
  assert.deepEqual([d.tire.km, d.lives[0].km, d.lives[0].cpk, d.movements[0].km_run], [8000, 8000, 27500, 8000]);
  assert.deepEqual(await ok(tireman, path, "POST", body), x);
  assert.equal((await detail(first.id)).tire.status, "estoque");
});

test("F1.1: rodagem ↔ estepe usa a leitura do veículo e soma km de duas vidas sem duplicar", async () => {
  const p = await pair("1E", "E1");
  const { vehicle, first, second } = p;
  await readKm(vehicle, 15000);
  await ok(tireman, p.path, "POST", { ...p.body, odometerKm: undefined });
  await assertSwap(p);
  await readKm(vehicle, 23000);
  for (const [t, km, run, cpk] of [[first, 5000, 5000, 44000], [second, 8000, 0, 27500]] as const) {
    const d = await detail(t.id);
    assert.deepEqual([d.tire.km, d.lives[0].km, d.tire.cpk, d.movements[0].km_run,
      d.movements[0].odometer_km], [km, km, cpk, run, 15000]);
  }
  const path = movementPath(first.id);
  await ok(tireman, path, "POST", move(3, "retirada", { odometerKm: 23000 }));
  assert.equal((await detail(first.id)).movements[0].km_run, 0);
  await ok(tireman, path, "POST", move(4, "envio_recapagem"));
  await ok(tireman, path, "POST", move(5, "retorno_recapagem", { costCents: 65000 }));
  await approve(first.id);
  await ok(tireman, path, "POST", move(6, "montagem", { vehicle, position: "1D", odometerKm: 23000 }));
  await readKm(vehicle, 28000);
  const open = await detail(first.id);
  assert.deepEqual(open.lives.map((l: any) => [l.km, l.cpk]), [[5000, 44000], [5000, 13000]]);
  assert.deepEqual([open.tire.km, open.tire.cost, open.tire.cpk], [10000, 285000, 28500]);
  await ok(tireman, path, "POST", move(7, "retirada", { odometerKm: 28000 }));
  const closed = await detail(first.id);
  assert.deepEqual(closed.lives, open.lives);
  assert.equal(closed.tire.cpk, open.tire.cpk);
});

test("F1.1: E1 ↔ E2 e posição livre de estepe não geram km nem CPK", async () => {
  const p = await pair("E1", "E2");
  await ok(tireman, p.path, "POST", p.body);
  await assertSwap(p);
  await readKm(p.vehicle, 50000);
  for (const t of [p.first, p.second]) {
    const d = await detail(t.id);
    assert.deepEqual([d.tire.km, d.tire.cpk, d.lives[0].km, d.movements[0].km_run], [0, null, 0, null]);
  }
  await ok(tireman, movementPath(p.first.id), "POST", move(3, "retirada", { odometerKm: 51000 }));
  await ok(tireman, movementPath(p.second.id), "POST", move(3, "rodizio", { position: "E2" }));
  assert.equal((await detail(p.second.id)).tire.km, 0);
});

test("F1.1: valida ambas as versões, posições, layout, veículo, estado, empresa e papel", async () => {
  const p = await pair(), another = await pair(), foreign = await pair("1E", "1D", other);
  const { path, body, first, second } = p;
  for (const key of ["first", "second"] as const)
    await fail(tireman, path, 409, "POST", { ...body, [key]: { ...body[key], baseVersion: 1 } }, "CONFLITO");
  await fail(tireman, path, 409, "POST", { ...body, first: { ...first, position: "2EE" } }, "CONFLITO");
  for (const invalid of [
    { second: { ...second, id: first.id.toUpperCase() } },
    { second: { ...second, position: first.position } },
    { second: { ...second, position: "9ZZ" } },
    { second: { ...second, baseVersion: undefined } },
    { second: another.second }, { odometerKm: 9999 }, { extra: 1 },
  ]) await fail(tireman, path, 422, "POST", { ...body, ...invalid });
  await fail(tireman, another.path, 422, "POST", body);
  await fail(tireman, path, 404, "POST", { ...body, second: foreign.second });
  await fail(other, foreign.path, 404, "POST", { ...foreign.body, first });
  await fail(finance, path, 403, "POST", body, "PERMISSAO");
  await fail(shop, path, 403, "POST", body, "SEGMENTO");
  await fail(tireman, movementPath(first.id), 409, "POST", move(2, "rodizio", { position: second.position }), "OCUPADA");
  assert.equal((await detail(first.id)).tire.version, 2);
  assert.equal((await detail(second.id)).tire.version, 2);
  assert.equal((await detail(second.id)).tire.km, 0);
  await admin.query("update vehicles set active=false where id=$1", [p.vehicle]);
  await fail(tireman, path, 422, "POST", body);
  await admin.query("update vehicles set active=true where id=$1", [p.vehicle]);
  await ok(tireman, movementPath(second.id), "POST", move(2, "retirada", { odometerKm: 10000 }));
  await fail(tireman, path, 422, "POST", { ...body, second: { ...second, baseVersion: 3 } });
  await ok(tireman, movementPath(second.id), "POST", move(3, "descarte", { reason: "sintético" }));
  await fail(tireman, path, 422, "POST", { ...body, second: { ...second, baseVersion: 4 } });
});

// A fila real do PostgreSQL, e não um atraso no cliente, determina quando
// soltar a transação de controle. O observador usa outra conexão.
async function waitForBlocker(...pids: number[]) {
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const { rows } = await admin.query(
      `select pid from pg_stat_activity where datname=current_database()
       and usename='syswork_runtime' and wait_event_type='Lock'
       and not (pid=any($1::int[])) and pg_blocking_pids(pid) && $1::int[]`, [pids],
    );
    if (rows.length) return rows[0].pid as number;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw Error("A operação não entrou na fila de bloqueios esperada.");
}

type Operation = () => Promise<Response>;
const post = (path: string, body: unknown): Operation => () => request(tireman, path, "POST", body);
async function compete(
  table: "vehicles" | "tires" | "tire_lives", target: string, first: Operation, second: Operation,
  expected: [number, number],
) {
  const gate = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await gate.connect();
  const requests: Promise<Response>[] = [];
  try {
    await gate.query("begin");
    const key = table === "tire_lives" ? "tire" : "id";
    const lock = await gate.query(`select pg_backend_pid() pid from ${table} where ${key}=$1 for update`, [target]);
    const pid = lock.rows[0].pid;
    requests.push(first());
    const waiting = await waitForBlocker(pid);
    requests.push(second());
    await waitForBlocker(pid, waiting);
  } finally {
    await gate.query("rollback");
    await gate.end();
  }
  const results = await Promise.all(requests);
  const payloads = await Promise.all(results.map((r) => r.json()));
  assert.deepEqual(results.map((r) => r.status), expected, JSON.stringify(payloads));
  return payloads;
}

for (const reverse of [false, true]) {
  test("F1.1: duas trocas concorrentes em ordem " + (reverse ? "inversa" : "igual"), async () => {
    const p = await pair();
    const competing = {
      ...p.body, mutationId: id(),
      first: reverse ? p.second : p.first, second: reverse ? p.first : p.second,
    };
    const [, conflict] = await compete("vehicles", p.vehicle, post(p.path, p.body),
      post(p.path, competing), [201, 409]);
    assert.equal(conflict.code, "CONFLITO");
    await assertSwap(p);
  });
}

test("F1.1: retirada e troca simultâneas têm somente uma vencedora em cada ordem", async () => {
  for (const swapFirst of [true, false]) {
    const p = await pair("1E", "E1");
    const swap = post(p.path, p.body);
    const remove = post(movementPath(p.first.id), move(2, "retirada", { odometerKm: 17000 }));
    await compete("vehicles", p.vehicle, swapFirst ? swap : remove, swapFirst ? remove : swap, [201, 409]);
    if (swapFirst) await assertSwap(p);
    else {
      const t = await detail(p.first.id), peer = await detail(p.second.id);
      assert.deepEqual([t.tire.status, t.tire.km, peer.tire.position, peer.tire.version], ["estoque", 7000, "E1", 2]);
      assert.equal(peer.movements.length, 2);
    }
  }
});

const measurement = () => ({
  mutationId: id(), grooveExt: 90, grooveCenter: 82, grooveInt: 85, pressurePsi: 105,
});

test("Signature: envio tardio preserva os extremos fora da janela de vinte aferições",async()=>{
  const t=await mk(manager,"SERIE-RC4");
  const now=Date.now();
  for(let i=0;i<=20;i++){
    const result=await ok(tireman,"frota/readings","POST",{
      ...measurement(),kind:"afericao",target:t.id,baseVersion:t.version,
      observedAt:new Date(now-i*1000).toISOString(),grooveExt:60+i
    });
    assert.equal(result.state,"registrada");
  }
  const record=await ok(tireman,tirePath(t.id));
  assert.equal(record.inspections.length,20);
  assert.equal(record.inspections[0].groove_ext,60);
  assert.equal(record.inspections[19].groove_ext,79);
  assert.equal(record.endpoints.find((e:{boundary:string})=>e.boundary==="first").groove_ext,80);
  assert.equal(record.endpoints.find((e:{boundary:string})=>e.boundary==="last").groove_ext,60);
  assert.equal(record.tire.spread,25);
});

test("F1.1: aferição concorrente lê a posição sob lock ou recusa versão antiga", async () => {
  for (const order of ["aferir antes", "aferir depois", "versão antiga"]) {
    const p = await pair();
    const swap = post(p.path, p.body);
    const inspect = post(tirePath(p.first.id) + "/inspections", {
      ...measurement(), baseVersion: order === "versão antiga" ? 2 : undefined,
    });
    const before = order === "aferir antes";
    await compete("vehicles", p.vehicle, before ? inspect : swap, before ? swap : inspect,
      [201, order === "versão antiga" ? 409 : 201]);
    const d = await detail(p.first.id);
    if (order === "versão antiga") assert.equal(d.inspections.length, 0);
    else assert.deepEqual(d.inspections.map((i: any) => [i.life, i.position]), [[0, before ? "1E" : "1D"]]);
    await assertSwap(p);
  }
});

test("F1.1: hodômetro concorrente fecha no marco correto e rejeita regressão na ordem inversa", async () => {
  for (const swapFirst of [true, false]) {
    const p = await pair("1E", "E1");
    const swap = post(p.path, p.body);
    const read = post(vehiclePath(p.vehicle) + "/odometer", { mutationId: id(), km: 18000 });
    await compete("vehicles", p.vehicle, swapFirst ? swap : read, swapFirst ? read : swap,
      [201, swapFirst ? 201 : 422]);
    const a = await detail(p.first.id), b = await detail(p.second.id);
    assert.deepEqual([a.tire.km, b.tire.km, a.tire.version, b.tire.version],
      swapFirst ? [5000, 3000, 3, 3] : [8000, 0, 2, 2]);
    assert.equal((await ok(manager, vehiclePath(p.vehicle))).vehicle.odometer_km, 18000);
  }
});

test("F1.1: duas montagens disputam a mesma vaga sem sobrescrever a primeira", async () => {
  const p = await pair();
  const a = await mk(manager, "MONT-A"), b = await mk(manager, "MONT-B");
  const mount = (t: string) => post(movementPath(t), move(1, "montagem", {
    vehicle: p.vehicle, position: "2EE", odometerKm: 11000,
  }));
  const [, loser] = await compete("vehicles", p.vehicle, mount(a.id), mount(b.id), [201, 409]);
  assert.equal(loser.code, "OCUPADA");
  assert.equal((await detail(a.id)).tire.position, "2EE");
  assert.equal((await detail(b.id)).tire.version, 1);
});

test("F1.1: envio, retorno, descarte e aferição são serializados pela carcaça", async () => {
  const t = await mk(manager, "VIDAS-F11");
  const path = movementPath(t.id);
  const inspect = () => post(tirePath(t.id) + "/inspections", measurement());
  await compete("tires", t.id, post(path, move(1, "envio_recapagem")),
    post(path, move(1, "descarte", { reason: "sintético" })), [201, 409]);
  await compete("tires", t.id, post(path, move(2, "retorno_recapagem", { costCents: 50000 })),
    inspect(), [201, 201]);
  const d = await detail(t.id);
  assert.equal(d.tire.min_groove, 82);
  assert.deepEqual(d.inspections.map((i: any) => [i.life, i.position]), [[1, null]]);
  await fail(tireman, tirePath(t.id) + "/inspections", 409, "POST", { ...measurement(), baseVersion: 2 });
  await compete("tires", t.id, post(path, move(3, "descarte", { reason: "sintético" })), inspect(), [201, 422]);
  assert.equal((await detail(t.id)).inspections.length, 1);
  assert.equal((await admin.query("select 1 from tire_lives where tire=$1 and ended_at is null", [t.id])).rowCount, 0);
});

test("F1.1: rollback real após movimentos, auditorias e recibo preserva todo o agregado", async () => {
  const p = await pair("1E", "E1");
  await readKm(p.vehicle, 12500);
  const snapshot = async () => (await admin.query(
    `select
       (select jsonb_agg(t order by id) from tires t where id=any($1)) tires,
       (select jsonb_agg(l order by tire,life) from tire_lives l where tire=any($1)) lives,
       (select jsonb_agg(m order by id) from tire_movements m where tire=any($1)) movements,
       (select jsonb_agg(a order by id) from audit a where resource=any($1) or resource=$2) audit,
       (select jsonb_agg(o order by id) from odometer_readings o where vehicle=$2) readings,
       (select to_jsonb(v) from vehicles v where id=$2) vehicle,
       (select to_jsonb(r) from receipts r where id=$3) receipt`,
    [[p.first.id, p.second.id], p.vehicle, p.body.mutationId],
  )).rows[0];
  const before = await snapshot(), initial = await detail(p.first.id);
  assert.equal(initial.tire.cpk, 88000);
  assert.match((await admin.query("select current_database() db")).rows[0].db, /^sw_test_[a-f0-9]{32}$/);
  // Só alcança a barreira se as duas auditorias apontarem para movimentos
  // já inseridos na transação. O UUID é gerado localmente pelo teste.
  await admin.query(`
    create function fail_f11_receipt() returns trigger language plpgsql as $$
    begin
      if (select count(*) from audit a join tire_movements m on m.id=(a.detail->>'movement')::uuid
          where a.correlation=(new.result->>'correlationId')::uuid and m.type='rodizio')=2 then
        perform pg_advisory_xact_lock(420523);
        raise exception 'falha F1.1 depois das escritas';
      end if;
      return new;
    end $$;
    create trigger fail_f11 after insert on receipts for each row
      when (new.id='${p.body.mutationId}') execute function fail_f11_receipt();
  `);
  const gate = (await admin.query("select pg_backend_pid() pid,pg_advisory_lock(420523)")).rows[0];
  const pending = request(tireman, p.path, "POST", p.body);
  try {
    await waitForBlocker(gate.pid);
    assert.deepEqual(await snapshot(), before, "escritas não confirmadas invisíveis a outra sessão");
    const visible = (await ok(manager, "frota/tires?q=F11-")).rows.find((t: any) => t.id === p.first.id);
    assert.deepEqual(visible, initial.tire);
  } finally {
    await admin.query("select pg_advisory_unlock(420523)");
    await admin.query("drop trigger fail_f11 on receipts; drop function fail_f11_receipt()");
  }
  const failed = await pending;
  assert.equal(failed.status, 500);
  assert.equal((await failed.json()).code, "INTERNO");
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await detail(p.first.id), initial);
  await ok(tireman, p.path, "POST", p.body);
  await assertSwap(p);
});

test("F1.1: diagnóstico sob RLS separa históricos sem corrigir nem estimar km", async () => {
  const p = await pair("1E", "E1"), foreign = await pair("1E", "E1", other);
  const scope = (await admin.query("select tenant,branch from tires where id=$1", [p.first.id])).rows[0];
  const sql = readFileSync("scripts/diagnostico-pneus.sql", "utf8");
  const {actor} = await ok(manager,"me");
  const diagnose = () => transaction(async (db) => {
    await db.query("set transaction read only");
    await setScope(db, scope);
    await db.query("select set_config('app.actor',$1,true)",[actor]);
    return (await db.query(sql)).rows;
  });
  assert.deepEqual(await diagnose(), []);
  await admin.query("update tires set mounted_km=9000 where id=any($1)", [[p.first.id, foreign.first.id]]);
  const d = await detail(p.first.id);
  assert.deepEqual([d.tire.km, d.tire.cpk, d.tire.km_incomplete], [0, null, true]);
  await fail(tireman, p.path, 422, "POST", p.body);
  const recovered = await diagnose();
  assert.equal(recovered.length, 1);
  assert.deepEqual([recovered[0].tire, recovered[0].classe], [p.first.id, "recuperavel"]);
  assert.equal((await admin.query("select mounted_km from tires where id=$1", [p.first.id])).rows[0].mounted_km, 9000);
  await admin.query("update tires set mounted_km=10000 where id=$1", [p.first.id]);
  await admin.query("update vehicles set odometer_km=null where id=$1", [p.vehicle]);
  await fail(tireman, p.path, 422, "POST", { ...p.body, odometerKm: undefined });
  await fail(tireman, movementPath(p.first.id), 422, "POST", move(2, "retirada"));
  await fail(tireman, movementPath(p.first.id), 422, "POST", move(2, "rodizio", { position: "E2" }));
  assert.deepEqual((await diagnose()).map((r) => r.classe), ["insuficiente", "insuficiente"]);
  await admin.query("update vehicles set odometer_km=10000 where id=$1", [p.vehicle]);
  await admin.query("update tire_lives set ended_at=clock_timestamp() where tire=$1", [p.first.id]);
  await fail(tireman, p.path, 422, "POST", p.body);
  assert.deepEqual((await diagnose()).map((r) => r.classe), ["divergente"]);
});

test("CPK: cadastro a partir da vida 2 preserva a distância conhecida sem completar a carcaça", async () => {
  const before = (await ok(manager, "frota/summary")).finance;
  const t = await ok(manager, "frota/tires", "POST", { ...newTire("PARCIAL-2", 10000), life: 2 });
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("HST4A54"));
  await approve(t.id);
  await ok(tireman, movementPath(t.id), "POST", move(1, "montagem", {
    vehicle: v.id, position: "1E", odometerKm: 100000,
  }));
  await ok(tireman, vehiclePath(v.id) + "/odometer", "POST", { mutationId: id(), km: 101000 });
  const mounted = await detail(t.id);
  assert.deepEqual([mounted.tire.km, mounted.tire.km_incomplete, mounted.tire.cpk], [1000, true, null]);
  assert.equal(mounted.lives[0].cpk, 10000);
  await ok(tireman, movementPath(t.id), "POST", move(2, "retirada", { odometerKm: 101000 }));
  const removed = await detail(t.id);
  assert.deepEqual([removed.tire.km, removed.tire.km_incomplete, removed.tire.cpk], [1000, true, null]);
  assert.deepEqual(removed.lives.map((l: any) => [l.life, l.km, l.cpk]), [[2, 1000, 10000]]);
  const after = (await ok(manager, "frota/summary")).finance;
  assert.equal(after.approved, before.approved + 10000);
  assert.deepEqual([after.eligible, after.cpk], [before.eligible, before.cpk]);
});

test("F1.1: limites de vida, custos, sulcos e constraints SQL", async () => {
  const t = await ok(manager, "frota/tires", "POST", { ...newTire("ULTIMA-VIDA"), life: 9 });
  await fail(manager, movementPath(t.id), 422, "POST", move(1, "envio_recapagem"));
  await fail(manager, movementPath(t.id), 422, "POST", move(1, "descarte", { costCents: 1, reason: "teste" }));
  for (const grooveExt of [-1, 301])
    await fail(tireman, tirePath(t.id) + "/inspections", 422, "POST", { ...measurement(), grooveExt });
  for (const grooveExt of [0, 300])
    await ok(tireman, tirePath(t.id) + "/inspections", "POST", { ...measurement(), grooveExt });
  await assert.rejects(admin.query("update tires set position='1E' where id=$1", [t.id]),
    { code: "23514", constraint: "tire_unmounted_clear" });
  await assert.rejects(admin.query("update tire_inspections set life=8 where tire=$1", [t.id]),
    { code: "23503", constraint: "inspection_life" });
  await assert.rejects(admin.query("update tire_movements set life=8 where tire=$1", [t.id]),
    { code: "23503", constraint: "movement_life" });
  await assert.rejects(admin.query("update tires set life=8 where id=$1", [t.id]),
    { code: "23503", constraint: "tire_current_life" });
  const p = await pair();
  await assert.rejects(admin.query("update tires set position='1D' where id=$1", [p.first.id]),
    { code: "23505", constraint: "tires_slot" });
  await assert.rejects(admin.query("update tire_movements set to_position=null where tire=$1 and type='montagem'", [p.first.id]),
    { code: "23514", constraint: "movement_route" });
});

test("F1.2: filial ativa limita leitura e escrita no PostgreSQL, troca e revogação", async () => {
  const first = await ok(manager, "me");
  const foreign = await ok(other, "me");
  const original = await mk(manager, "FILIAL-ORIGEM");
  const originalVehicle = await ok(manager, "frota/vehicles", "POST", newVehicle("FIL1A01"));
  const creator = await login("admin@rotaazul.example");
  const { member } = await ok(creator, "branches", "POST", { name: "Outra filial" });
  const change = await request(creator, "switch", "POST", { member });
  assert.equal(change.status, 201);
  const second = change.headers.get("set-cookie")!.split(";")[0];
  const target = await ok(second, "me");
  const empty=await ok(second,"frota/summary");
  const basis=await ok(second,"frota/cpk-basis");
  assert.deepEqual([basis.total,basis.distance,basis.amount,basis.cpk,basis.rows],[0,0,0,null,[]]);
  assert.deepEqual([empty.vehicles,empty.tires,empty.finance.cpk,empty.finance.approved,empty.conflicts],[0,0,null,0,0]);
  assert.equal(first.tenant, target.tenant);
  assert.notEqual(first.branch, target.branch);
  await fail(creator, "me", 401);
  await fail(second, "switch", 403, "POST", { member: foreign.member });
  const vehicle = await ok(second, "frota/vehicles", "POST", newVehicle("FIL1A02"));
  const tire = await mk(second, "FILIAL-DESTINO");
  const report4="frota/intelligence?report=fleet"+period4()
  assert.deepEqual((await ok(owner,report4+"&unit="+target.branch)).rows.map((r:any)=>r[0]),["FIL1A02"])
  assert.equal((await ok(owner,report4+"&group=unit")).rows.length,2)
  await fail(manager,report4+"&unit="+target.branch,403)
  await fail(second, "frota/tires/" + original.id, 404);
  await fail(second, "frota/vehicles/" + originalVehicle.id, 404);
  for (const session of [owner, manager, tireman, finance, other]) {
    assert.deepEqual((await ok(session, "frota/tires?q=FILIAL-DESTINO")).rows, []);
    await fail(session, "frota/vehicles/" + vehicle.id, 404);
    await fail(session, "frota/tires/" + tire.id, 404);
    if (session !== owner) await fail(session, "switch", 403, "POST", { member });
  }
  await fail(tireman, movementPath(original.id), 422, "POST",
    move(1,"montagem",{vehicle:vehicle.id,position:"1E",odometerKm:100000}));
  await fail(tireman, movementPath(tire.id), 404, "POST", move(1,"descarte",{reason:"vetado"}));
  await fail(manager, "frota/vehicles/"+vehicle.id+"/odometer", 422, "POST", {mutationId:id(),km:110000});
  await fail(tireman, "frota/tires/"+tire.id+"/inspections", 404, "POST",
    {mutationId:id(),grooveExt:31,grooveInt:32,grooveCenter:33,pressurePsi:90});
  await transaction(async db => {
    await setScope(db, target);
    await db.query("select set_config('app.actor',$1,true)",[first.actor]);
    for (const table of ["tires","vehicles","tire_lives","tire_movements","odometer_readings"])
      assert.equal((await db.query("select * from "+table)).rowCount,0);
    await setScope(db, first);
    assert.equal((await db.query("select * from tires where id=$1",[original.id])).rowCount,1);
    assert.equal((await db.query("update tires set version=version+1 where id=$1",[tire.id])).rowCount,0);
  });
  await assert.rejects(transaction(async db => {
    await setScope(db, first);
    await db.query("select set_config('app.actor',$1,true)",[first.actor]);
    await db.query("insert into odometer_readings(vehicle,actor,km,source) values($1,$2,1,'manual')",[vehicle.id,first.actor]);
  }), {code:"23503"});
  await admin.query("update memberships set active=false where id=$1",[member]);
  await fail(second, "frota/tires",401);
  await fail(owner,report4+"&unit="+target.branch,403)
  await fail(owner,"switch",403,"POST",{member});
});

test("F1.2: custo pendente não entra no CPK, concorrência e replay decidem uma vez", async () => {
  const t = await mk(manager, "CUSTO-ALVO");
  const v = await ok(manager, "frota/vehicles", "POST", newVehicle("COS1A01"));
  await ok(tireman, movementPath(t.id), "POST", move(1, "montagem", {vehicle:v.id,position:"1E",odometerKm:100000}));
  await readKm(v.id,101000);
  const repair = move(2,"conserto",{costCents:15000});
  await ok(tireman, movementPath(t.id), "POST", repair);
  await ok(tireman, movementPath(t.id), "POST", repair);
  const d = await detail(t.id);
  assert.deepEqual([d.tire.version,d.tire.cost,d.tire.cpk],[3,220000,220000]);
  const m = d.movements[0];
  assert.equal(m.cost_state,"pendente");
  const path = "frota/costs/"+m.id+"/decision";
  const body = {mutationId:id(),decision:"aprovado",note:"Orçamento conferido"};
  const second = {...body,mutationId:id()};
  await fail(tireman,"frota/costs",403);
  await fail(owner,path,403,"POST",body);
  await fail(tireman,path,403,"POST",body);
  await fail(other,path,404,"POST",body);
  assert.ok(!(await ok(other,"frota/costs")).rows.some((x:any)=>x.id===m.id));
  const hidden = await ok(tireman,"frota/tires/"+t.id);
  assert.doesNotMatch(JSON.stringify(hidden), /"((?:cost|legacy|cpk)[^"]*|unverified)":/i);
  const races = await Promise.all([request(manager,path,"POST",body),request(finance,path,"POST",second)]);
  assert.deepEqual(races.map(r=>r.status).sort(),[201,409]);
  const winner = races[0].ok ? manager : finance;
  const intent = races[0].ok ? body : second;
  assert.deepEqual(await ok(winner,path,"POST",intent),{id:m.id,decision:"aprovado"});
  await fail(winner,path,409,"POST",{...intent,decision:"rejeitado"});
  const approved = await detail(t.id);
  assert.deepEqual([approved.tire.cost,approved.tire.cpk,approved.lives[0].costCents],[235000,235000,235000]);
  assert.equal((await admin.query("select 1 from audit where action='custo.aprovado' and resource=$1",[m.id])).rowCount,1);
  await ok(tireman,movementPath(t.id),"POST",move(3,"conserto",{costCents:1000}));
  const last = (await detail(t.id)).movements[0];
  await ok(finance,"frota/costs/"+last.id+"/decision","POST",{mutationId:id(),decision:"rejeitado",note:"Documento duplicado"});
  const list = (await ok(owner,"frota/costs")).rows.find((x:any)=>x.id===last.id);
  assert.equal(list.note,"Documento duplicado");
  assert.ok(list.decided_at && list.reviewer);
  assert.equal((await detail(t.id)).tire.cpk,235000);
});

test("F1.2: quem registrou o custo não decide enquanto houver outro aprovador na filial", async () => {
  const t = await ok(manager, "frota/tires", "POST", newTire("CUSTO-PROPRIO"));
  const pending = (await detail(t.id)).movements[0];
  assert.equal(pending.cost_state, "pendente");
  const path = "frota/costs/" + pending.id + "/decision";
  const body = { mutationId: id(), decision: "aprovado", note: "Aprovação própria" };
  for (const decision of ["aprovado", "rejeitado"])
    await fail(manager, path, 403, "POST", { ...body, mutationId: id(), decision }, "AUTOAPROVACAO");
  assert.equal((await ok(manager, "frota/costs")).rows.find((x: any) => x.id === pending.id).decidable, false);
  assert.equal((await ok(finance, "frota/costs")).rows.find((x: any) => x.id === pending.id).decidable, true);
  assert.equal((await detail(t.id)).movements[0].cost_state, "pendente");
  // A política RLS também recusa a decisão própria direto no banco, sem passar pela API.
  const managerScope = await ok(manager, "me");
  await assert.rejects(
    transaction(async (db) => {
      await setScope(db, managerScope);
      await db.query("select set_config('app.actor',$1,true)", [managerScope.actor]);
      await db.query(
        "insert into tire_cost_decisions(movement,decision,note,actor) values($1,'aprovado','Direto no banco',$2)",
        [pending.id, managerScope.actor],
      );
    }),
    { code: "42501" },
  );
  assert.equal((await detail(t.id)).movements[0].cost_state, "pendente");
  // Outro aprovador da mesma filial decide normalmente e o CPK passa a contar o custo.
  await ok(finance, path, "POST", { mutationId: id(), decision: "aprovado", note: "Conferência da nota sintética" });
  const approved = await detail(t.id);
  assert.equal(approved.movements[0].cost_state, "aprovado");
  assert.equal(approved.tire.cost, 220000);
  // Repetir a tentativa própria depois da decisão continua sendo conflito, não autoaprovação.
  await fail(manager, path, 409, "POST", { ...body, mutationId: id() }, "CONFLITO");
});

test("F1.2: uma decisão concorrente aparece por inteiro na carcaça, vida e histórico", async () => {
  const t = await ok(manager, "frota/tires", "POST", newTire("CUSTO-LEITURA"));
  const purchase = (await detail(t.id)).movements[0];
  const [, snapshot] = await compete("tire_lives", t.id,
    () => request(finance, "frota/costs/" + purchase.id + "/decision", "POST", {
      mutationId: id(), decision: "aprovado", note: "Compra conferida",
    }),
    () => request(manager, "frota/tires/" + t.id), [201, 200]);
  assert.deepEqual(
    [snapshot.tire.cost, snapshot.lives[0].costCents, snapshot.movements[0].cost_state],
    [220000, 220000, "aprovado"],
  );
});

test("F1.2: legado sem prova continua intacto e não recebe decisão automática", async () => {
  const t = await ok(manager,"frota/tires","POST",newTire("ANTIGO-SEM-NOTA"));
  await admin.query("update tire_movements set submitted_at=null where tire=$1",[t.id]);
  await admin.query("update tire_lives set cost_cents=220000,km=1000 where tire=$1",[t.id]);
  const d = await detail(t.id);
  assert.deepEqual([d.tire.cost,d.tire.cpk,d.lives[0].legacy,d.lives[0].cpk,d.movements[0].cost_state],
    [0,null,220000,null,"sem_evidencia"]);
  await fail(manager,"frota/costs/"+d.movements[0].id+"/decision",409,"POST",
    {mutationId:id(),decision:"aprovado",note:"Sem comprovante"});
  assert.equal((await admin.query("select cost_cents from tire_lives where tire=$1",[t.id])).rows[0].cost_cents,220000);
});

test("Console: runtime não lê material de autenticação nem cria sessões diretamente",async()=>{
  for(const sql of ["select token from sessions","insert into sessions default values",
    "select * from web_login_record('teste@example.invalid')","select * from operation_status('worker')",
    "select password from accounts","select digest from recovery_keys",
    "update accounts set password='denied' where false","select password from platform_users","select digest from platform_codes",
    "select digest from platform_sessions","insert into platform_sessions default values",
    "update platform_codes set used_at=now() where false"]) {
    await assert.rejects(pool.query(sql),{code:"42501"});
  }
  assert.equal((await pool.query("select email from platform_users")).rowCount,0);
});

test("Correções web: prévia, segunda pessoa, isolamento e reflexo no CPK", async () => {
  const path = "frota/adjustments";
  const v = await ok(manager,"frota/vehicles","POST",newVehicle("AJU1B09"));
  const t = await ok(manager,"frota/tires","POST",newTire("AJUSTE-09",10000));
  const m = (await detail(t.id)).movements[0];
  await ok(finance,`frota/costs/${m.id}/decision`,"POST",{mutationId:id(),decision:"aprovado",note:"Conferido na origem"});
  await ok(tireman,movementPath(t.id),"POST",move(t.version,"montagem",{vehicle:v.id,position:"1E",odometerKm:100000}));
  await ok(tireman,`frota/vehicles/${v.id}/odometer`,"POST",{mutationId:id(),km:100300});
  await ok(tireman,`frota/vehicles/${v.id}/odometer`,"POST",{mutationId:id(),km:101000});
  await fail(tireman,path,403);
  const options=(await ok(manager,path)).options;
  const older=options.find((x:any)=>x.label==="AJU1B09" && x.original===100300);
  await fail(manager,path+"/preview",409,"POST",{kind:"km",target:older.target,proposed:102000,reason:"Ultrapassa a próxima leitura"});
  const propose=async(label:string,proposed:number,who:string,historical=false)=>{
    const row=options.find((x:any)=>x.label===label && x.historical===historical);
    assert.ok(row,label);
    const input={kind:row.kind,target:row.target,proposed,reason:"Conferência documental"};
    const preview=await ok(who,path+"/preview","POST",input);
    await fail(otherFinance,path+"/preview",404,"POST",input);
    const body={...input,mutationId:id(),preview:preview.preview};
    const proposal=await ok(who,path,"POST",body);
    assert.deepEqual(await ok(who,path,"POST",body),proposal);
    return {url:`${path}/${proposal.id}/review`,effect:preview.impact.effects[0]};
  };
  const km=await propose("AJU1B09",100500,owner);
  assert.deepEqual([km.effect.distance,km.effect.nextKm],[1000,500]);
  const check={mutationId:id(),accepted:true,reason:"Documento confirmado"};
  await fail(finance,km.url,403,"POST",check);
  await ok(manager,km.url,"POST",check);
  assert.equal((await ok(manager,"frota/vehicles/"+v.id)).vehicle.odometer_km,100500);
  const intermediate=await propose("AJU1B09",100400,owner,true);
  assert.equal(intermediate.effect.nextKm,500);
  await ok(manager,intermediate.url,"POST",{...check,mutationId:id()});
  assert.equal((await ok(manager,"frota/vehicles/"+v.id)).vehicle.odometer_km,100500);
  const cost=await propose("AJUSTE-09",12000,manager);
  assert.deepEqual([cost.effect.before,cost.effect.after],[20000,24000]);
  await fail(manager,cost.url,403,"POST",{...check,mutationId:id()});
  const results=await Promise.all([id(),id()].map(mutationId=>request(finance,cost.url,"POST",{...check,mutationId})));
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  assert.equal((await detail(t.id)).movements.find((x:any)=>x.id===m.id).cost_cents,12000);
  assert.equal((await ok(manager,path)).rows.find((x:any)=>x.impact.label==="AJUSTE-09").original,10000);
  const current=async()=>(await ok(finance,"frota/costs")).rows.find((x:any)=>x.id===m.id);
  assert.equal((await current()).original_cents,10000);
  assert.equal((await current()).cost_cents,12000);
  await ok(finance,`frota/costs/${m.id}/reversal`,"POST",{mutationId:id(),reason:"Cancelamento da nota conferida"});
  assert.equal((await current()).state,"pendente");
  assert.equal((await ok(manager,path)).rows.find((x:any)=>x.impact.label==="AJUSTE-09").reversed,true);
  await ok(finance,`frota/costs/${m.id}/decision`,"POST",{mutationId:id(),decision:"aprovado",note:"Conferido valor original"});
  assert.equal((await current()).cost_cents,10000);
  const history=(await detail(t.id)).cpkHistory;
  assert.deepEqual(history.slice(0,5).map((e:any)=>[e.kind,e.before,e.after]),[
    ["aprovacao",0,20000],["estorno",24000,0],["compensacao",20000,24000],
    ["correcao_km",20000,20000],["correcao_km",10000,20000],
  ]);
  assert.equal((await ok(tireman,"frota/tires/"+t.id)).cpkHistory,undefined);
  const fresh=await ok(manager,"frota/vehicles","POST",newVehicle("AJU1B10"));
  const target=(await ok(manager,path)).options.find((x:any)=>x.label==="AJU1B10").target;
  const input={kind:"km",target,proposed:100100,reason:"Correção na leitura inicial"};
  const simulation=await ok(manager,path+"/preview","POST",input);
  await fail(manager,path,409,"POST",{...input,mutationId:id(),preview:simulation.preview});
  const proposal=await ok(owner,path,"POST",{...input,mutationId:id(),preview:simulation.preview});
  await ok(tireman,`frota/vehicles/${fresh.id}/odometer`,"POST",{mutationId:id(),km:100200});
  await fail(owner,path,409,"POST",{...input,mutationId:id(),preview:simulation.preview});
  await fail(manager,`${path}/${proposal.id}/review`,409,"POST",{...check,mutationId:id()});
  await ok(manager,`${path}/${proposal.id}/review`,"POST",{...check,accepted:false,mutationId:id()});
  assert.equal((await ok(manager,"frota/vehicles/"+fresh.id)).vehicle.odometer_km,100200);
  const closed=(await admin.query(`insert into odometer_readings(tenant,branch,vehicle,km,source,actor,at)
    select tenant,branch,vehicle,99000,'manual',actor,now()-interval '2 months' from odometer_readings where id=$1 returning id`,[target])).rows[0];
  await fail(owner,path+"/preview",409,"POST",{...input,target:closed.id,proposed:99500});
});

test("Fechamento mensal: só a diferença entra na filial e no mês da conferência",async()=>{
  const path="frota/adjustments";
  const otherBefore=(await ok(otherFinance,path)).periods;
  const actor=(await ok(finance,"me")).actor;
  for(const proposed of [24000,16500]){
    const tire=await ok(manager,"frota/tires","POST",newTire(`MES-${proposed}`,20000));
    const movement=(await detail(tire.id)).movements[0];
    const origin=(await admin.query(`insert into tire_cost_decisions(tenant,branch,movement,actor,decision,note,at)
      select tenant,branch,id,$2,'aprovado','Documento do mês fechado',now()-interval '3 months'
      from tire_movements where id=$1 returning id,period`,[movement.id,actor])).rows[0];
    const before=await ok(manager,path);
    const closed=before.periods.find((p:any)=>p.period===origin.period);
    assert.equal(closed.open,false);
    const open=before.periods.find((p:any)=>p.open);
    await fail(finance,`frota/costs/${movement.id}/reversal`,409,"POST",{mutationId:id(),reason:"Não reabrir o mês"});
    const input={target:origin.id,kind:"custo",proposed,reason:"Acerto de competência anterior"};
    const sim=await ok(manager,path+"/preview","POST",input);
    assert.deepEqual([sim.impact.origin,sim.impact.period],[closed.period,open.period]);
    const proposal=await ok(manager,path,"POST",{...input,preview:sim.preview,mutationId:id()});
    assert.deepEqual((await ok(manager,path)).periods,before.periods);
    const decision={mutationId:id(),accepted:true,reason:"Conferido com documento original"};
    for(let n=0;n<2;n++) await ok(finance,`${path}/${proposal.id}/review`,"POST",decision);
    const after=(await ok(manager,path)).periods;
    assert.deepEqual(after.find((p:any)=>p.period===closed.period),closed);
    const posted=after.find((p:any)=>p.open);
    assert.equal(posted.total-open.total,proposed-20000);
    assert.equal(posted.adjustments-open.adjustments,proposed-20000);
    assert.equal((await detail(tire.id)).lives[0].costCents,proposed);
    assert.equal((await admin.query("select cost_cents from tire_movements where id=$1",[movement.id])).rows[0].cost_cents,20000);
  }
  assert.deepEqual((await ok(otherFinance,path)).periods,otherBefore);
});

test("F1.2: estorno de decisão devolve o custo à pendência e preserva o histórico", async () => {
  const plate = "EST1A10";
  const vehicle = await ok(manager, "frota/vehicles", "POST", newVehicle(plate, 100000));
  const tire = await ok(manager, "frota/tires", "POST", newTire("ESTORNO-1", 10001));
  let version = tire.version;
  version = (await ok(tireman, movementPath(tire.id), "POST",
    move(version, "montagem", { vehicle: vehicle.id, position: "1E", odometerKm: 100000 }))).version;
  version = (await ok(tireman, movementPath(tire.id), "POST",
    move(version, "retirada", { odometerKm: 101000 }))).version;
  await ok(manager, movementPath(tire.id), "POST", move(version, "descarte", { reason: "Fim da vida" }));
  const acquisition = (await detail(tire.id)).movements.find((m: any) => m.type === "cadastro");
  assert.equal(acquisition.cost_state, "pendente");
  await ok(finance, "frota/costs/" + acquisition.id + "/decision", "POST", {
    mutationId: id(), decision: "aprovado", note: "Nota inicial conferida",
  });
  const path = "frota/costs/" + acquisition.id + "/reversal";
  assert.ok(!(await ok(manager,"frota/adjustments")).options.some((x:any)=>x.label==="ESTORNO-1"));
  const decisionPath = "frota/costs/" + acquisition.id + "/decision";
  const shares = async (report: string) =>
    (await ok(manager, "frota/intelligence?report=" + report + period4())).rows
      .filter((r: any) => r[1] === "ESTORNO-1");
  assert.equal((await shares("allocation")).length, 1);
  assert.equal((await shares("attribution")).length, 1);
  const before = (await ok(manager, "frota/summary")).finance;
  const body = { mutationId: id(), reason: "Nota cancelada pelo fornecedor" };
  await fail(manager, path, 403, "POST", body, "AUTOAPROVACAO");
  await fail(tireman, path, 403, "POST", body);
  await fail(owner, path, 403, "POST", body);
  await fail(otherFinance, path, 404, "POST", body);
  await fail(finance, path, 422, "POST", { mutationId: id(), reason: "abc" });
  await fail(finance, path, 422, "POST", { mutationId: id(), reason: "Motivo válido", extra: 1 });
  await fail(finance, "frota/costs/" + id() + "/reversal", 404, "POST", body);
  const decision = (await admin.query(
    "select id from tire_cost_decisions where movement=$1", [acquisition.id],
  )).rows[0];
  const managerScope = await ok(manager, "me");
  await assert.rejects(
    transaction(async (db) => {
      await setScope(db, managerScope);
      await db.query("select set_config('app.actor',$1,true)", [managerScope.actor]);
      await db.query(
        "insert into tire_cost_reversals(movement,decision,reason,actor) values($1,$2,$3,$4)",
        [acquisition.id, decision.id, "Estorno direto no banco", managerScope.actor],
      );
    }),
    { code: "42501" },
  );
  await ok(manager, "frota/signals", "POST", { action: "evaluate", mutationId: id() });
  assert.equal((await admin.query(
    "select 1 from bi_inbox where code='cost' and resource=$1 and resolved is null",
    [acquisition.id],
  )).rowCount, 0);
  const [reversed, replay] = await Promise.all([
    ok(finance, path, "POST", body),
    ok(finance, path, "POST", body),
  ]);
  assert.deepEqual(reversed, replay);
  assert.equal(reversed.movement, acquisition.id);
  assert.ok(reversed.id);
  await fail(finance, path, 409, "POST", { ...body, mutationId: id() }, "CONFLITO");
  const events = await admin.query(
    "select id,decision,note from tire_cost_decisions where movement=$1 order by at,id",
    [acquisition.id],
  );
  assert.deepEqual(events.rows, [{ id: decision.id, decision: "aprovado", note: "Nota inicial conferida" }]);
  assert.equal((await admin.query("select count(*)::int n from tire_cost_current where movement=$1",
    [acquisition.id])).rows[0].n, 0);
  const trail = await admin.query(
    "select id,decision,reason from tire_cost_reversals where movement=$1", [acquisition.id],
  );
  assert.deepEqual(trail.rows, [{ id: reversed.id, decision: decision.id, reason: body.reason }]);
  const auditRows = await admin.query(
    "select detail from audit where action='custo.estorno' and resource=$1", [acquisition.id],
  );
  assert.equal(auditRows.rowCount, 1);
  const auditDetail = typeof auditRows.rows[0].detail === "string"
    ? JSON.parse(auditRows.rows[0].detail) : auditRows.rows[0].detail;
  assert.deepEqual([auditDetail.decision, auditDetail.reason], [decision.id, body.reason]);
  const pending = (await ok(manager, "frota/costs")).rows.find((r: any) => r.id === acquisition.id);
  assert.equal(pending.state, "pendente");
  assert.equal(pending.decided_at, null);
  assert.equal(pending.decidable, false);
  assert.equal((await ok(finance, "frota/costs")).rows.find((r: any) => r.id === acquisition.id).decidable, true);
  assert.equal(pending.reversals.length, 1);
  const financeName = (await ok(finance, "me")).name;
  assert.deepEqual(
    [pending.reversals[0].id, pending.reversals[0].decision, pending.reversals[0].note,
      pending.reversals[0].reviewer, pending.reversals[0].reason, pending.reversals[0].actor],
    [reversed.id, "aprovado", "Nota inicial conferida",
      financeName, body.reason, financeName],
  );
  const afterUndo = await detail(tire.id);
  const acquisitionUndo = afterUndo.movements.find((m: any) => m.id === acquisition.id);
  assert.equal(acquisitionUndo.cost_state, "pendente");
  assert.equal(acquisitionUndo.reversals.length, 1);
  assert.equal(afterUndo.tire.cost, 0);
  assert.equal(afterUndo.lives[0].costCents, 0);
  const summaryUndo = (await ok(manager, "frota/summary")).finance;
  assert.equal(before.approved - summaryUndo.approved, 10001);
  assert.equal(summaryUndo.pending - before.pending, 1);
  assert.equal((await shares("allocation")).length, 0);
  assert.equal((await shares("attribution")).length, 0);
  const cpkUndo = (await ok(manager, "frota/intelligence?report=cpk&group=fire" + period4()))
    .rows.find((r: any) => r[0] === "ESTORNO-1");
  assert.deepEqual([cpkUndo[2], cpkUndo[7]], [0, null]);
  await ok(manager, "frota/signals", "POST", { action: "evaluate", mutationId: id() });
  assert.equal((await admin.query(
    "select 1 from bi_inbox where code='cost' and resource=$1 and resolved is null",
    [acquisition.id],
  )).rowCount, 1);
  await ok(finance, decisionPath, "POST", {
    mutationId: id(), decision: "aprovado", note: "Reconferida após estorno",
  });
  const again = (await ok(manager, "frota/costs")).rows.find((r: any) => r.id === acquisition.id);
  assert.equal(again.state, "aprovado");
  assert.equal(again.note, "Reconferida após estorno");
  assert.equal(again.reversals.length, 1);
  assert.equal((await admin.query("select count(*)::int n from tire_cost_decisions where movement=$1",
    [acquisition.id])).rows[0].n, 2);
  assert.equal((await admin.query("select count(*)::int n from audit where action='custo.aprovado' and resource=$1",
    [acquisition.id])).rows[0].n, 2);
  assert.equal((await shares("allocation")).length, 1);
  assert.equal((await shares("attribution")).length, 1);
  const cpkAgain = (await ok(manager, "frota/intelligence?report=cpk&group=fire" + period4()))
    .rows.find((r: any) => r[0] === "ESTORNO-1");
  assert.deepEqual([cpkAgain[2], cpkAgain[7]], [1, 0.10001]);
  const summaryAgain = (await ok(manager, "frota/summary")).finance;
  assert.deepEqual([summaryAgain.approved, summaryAgain.pending], [before.approved, before.pending]);
  await ok(manager, "frota/signals", "POST", { action: "evaluate", mutationId: id() });
  assert.equal((await admin.query(
    "select 1 from bi_inbox where code='cost' and resource=$1 and resolved is null",
    [acquisition.id],
  )).rowCount, 0);
  // A decisão rejeitada também pode ser estornada, voltando à pendência.
  const rejectedTire = await ok(manager, "frota/tires", "POST", newTire("ESTORNO-REJ", 5000));
  const rejectedCost = (await detail(rejectedTire.id)).movements[0];
  await ok(finance, "frota/costs/" + rejectedCost.id + "/decision", "POST", {
    mutationId: id(), decision: "rejeitado", note: "Documento ilegível",
  });
  await ok(finance, "frota/costs/" + rejectedCost.id + "/reversal", "POST", {
    mutationId: id(), reason: "Nova fotografia anexada",
  });
  const reopened = (await ok(manager, "frota/costs")).rows.find((r: any) => r.id === rejectedCost.id);
  assert.equal(reopened.state, "pendente");
  assert.equal(reopened.reversals[0].decision, "rejeitado");
  await ok(finance, "frota/costs/" + rejectedCost.id + "/decision", "POST", {
    mutationId: id(), decision: "aprovado", note: "Documento legível após reenvio",
  });
  assert.equal((await ok(manager, "frota/costs")).rows.find((r: any) => r.id === rejectedCost.id).state, "aprovado");
  // Em concorrência com identificadores distintos, apenas um estorno vence.
  const race = await Promise.all([
    { mutationId: id(), reason: "Estorno concorrente A" },
    { mutationId: id(), reason: "Estorno concorrente B" },
  ].map((payload) => request(finance, path, "POST", payload)));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await ok(manager, "frota/costs")).rows.find((r: any) => r.id === acquisition.id).state, "pendente");
  assert.equal((await admin.query("select count(*)::int n from tire_cost_reversals where movement=$1",
    [acquisition.id])).rows[0].n, 2);
  // Custo sem decisão ativa não tem o que estornar.
  const pendingTire = await ok(manager, "frota/tires", "POST", newTire("ESTORNO-PEND", 1000));
  const pendingCost = (await detail(pendingTire.id)).movements[0];
  await fail(finance, "frota/costs/" + pendingCost.id + "/reversal", 409, "POST",
    { mutationId: id(), reason: "Sem decisão para estornar" }, "CONFLITO");
});

test("F1.2: trigger impede duas decisões ativas em inserções diretas concorrentes", async () => {
  const t = await ok(manager, "frota/tires", "POST", newTire("DECISAO-CORRIDA"));
  const movement = (await detail(t.id)).movements[0];
  assert.equal(movement.cost_state, "pendente");
  const scope = await ok(finance, "me");
  const first = await pool.connect();
  const second = await pool.connect();
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    for (const db of [first, second]) {
      await db.query("begin");
      await setScope(db, scope);
      await db.query("select set_config('app.actor',$1,true)", [scope.actor]);
    }
    const firstPid = (await first.query("select pg_backend_pid()::int pid")).rows[0].pid;
    const secondPid = (await second.query("select pg_backend_pid()::int pid")).rows[0].pid;
    const insert = (db: typeof first, decision: string) => db.query(
      "insert into tire_cost_decisions(movement,decision,note,actor) values($1,$2,'Inserção direta concorrente',$3)",
      [movement.id, decision, scope.actor],
    );
    await insert(first, "aprovado");
    const pending = insert(second, "rejeitado").then(
      () => ({ ok: true, code: "" }),
      (error: { code?: string }) => ({ ok: false, code: error.code ?? "" }),
    );
    let blocked = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const waiting = (await admin.query(
        "select $1::int = any(pg_blocking_pids($2::int)) blocked",
        [firstPid, secondPid],
      )).rows[0].blocked;
      if (waiting) {
        blocked = true;
        break;
      }
      await pause(10);
    }
    await first.query("commit");
    const outcome = await pending;
    assert.equal(blocked, true);
    assert.deepEqual(outcome, { ok: false, code: "23505" });
    await second.query("rollback");
    const active = (await admin.query(
      "select decision from tire_cost_current where movement=$1", [movement.id],
    )).rows;
    assert.deepEqual(active, [{ decision: "aprovado" }]);
    assert.equal((await admin.query(
      "select count(*)::int n from tire_cost_decisions where movement=$1", [movement.id],
    )).rows[0].n, 1);
  } finally {
    for (const db of [first, second]) {
      try { await db.query("rollback"); } catch {}
      db.release();
    }
  }
});

test("F1.2: fila de leituras, replay e decisão exclusiva do gestor sem reapontar aferição", async () => {
  const p=await pair("1E","E1");
  const observedAt=new Date().toISOString();
  const stale={mutationId:id(),target:p.first.id,kind:"afericao",baseVersion:2,observedAt,
    grooveExt:55,grooveInt:56,grooveCenter:57,pressurePsi:90};
  await ok(tireman,p.path,"POST",p.body);
  const path="frota/readings";
  await fail(other,path,404,"POST",stale);
  await fail(finance,path,403,"POST",stale);
  const conflict=await ok(tireman,path,"POST",stale);
  assert.equal(conflict.state,"conflito");
  assert.deepEqual(await ok(tireman,path,"POST",stale),conflict);
  await fail(tireman,path,409,"POST",{...stale,pressurePsi:100});
  const conflicts="frota/conflicts";
  const review=(key:string)=>conflicts+"/"+key+"/resolve";
  assert.ok((await ok(manager,conflicts)).rows.some((c:any)=>c.id===conflict.id));
  assert.deepEqual((await ok(other,conflicts)).rows,[]);
  const reject={mutationId:id(),action:"descartar",note:"Repetir no novo mapa"};
  for (const c of [tireman,owner,finance]) await fail(c,review(conflict.id),403,"POST",reject);
  await fail(other,review(conflict.id),404,"POST",reject);
  await fail(manager,review(conflict.id),409,"POST",{...reject,action:"corrigir",km:16000});
  await ok(manager,review(conflict.id),"POST",reject);
  await ok(manager,review(conflict.id),"POST",reject);
  await fail(manager,review(conflict.id),409,"POST",{...reject,mutationId:id()});
  assert.deepEqual((await detail(p.first.id)).inspections,[]);
  const valid={...stale,baseVersion:3,mutationId:id(),observedAt:new Date().toISOString()};
  for(let i=0;i<2;i++) assert.equal((await ok(tireman,path,"POST",valid)).state,"registrada");
  const inspections=(await detail(p.first.id)).inspections;
  assert.deepEqual(inspections.map((i:any)=>[i.position,i.observed_at]),[["E1",valid.observedAt]]);
  const reading={mutationId:id(),target:p.vehicle,kind:"km",km:4000,observedAt};
  const bad=await ok(tireman,path,"POST",reading);
  assert.equal(bad.state,"conflito");
  const fix={mutationId:id(),action:"corrigir",note:"Foto conferida",km:18000};
  await ok(manager,review(bad.id),"POST",fix);
  await ok(manager,review(bad.id),"POST",fix);
  assert.equal((await admin.query("select 1 from odometer_readings where vehicle=$1 and km=18000",[p.vehicle])).rowCount,1);
  assert.equal((await ok(manager,vehiclePath(p.vehicle))).vehicle.odometer_km,18000);
});

test("F1.2: relógio adiantado segue para revisão sem bloquear a próxima leitura", async () => {
  const vehicle = await ok(manager, "frota/vehicles", "POST", newVehicle("CLK1A23"));
  const future = {
    kind: "km", target: vehicle.id, km: 100500, mutationId: id(),
    observedAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  const conflict = await ok(tireman, "frota/readings", "POST", future);
  assert.equal(conflict.state, "conflito");
  assert.deepEqual(await ok(tireman, "frota/readings", "POST", future), conflict);
  const queue = await ok(manager, "frota/conflicts");
  assert.equal(queue.rows.find((c: any) => c.id === conflict.id).valid_clock, false);
  const path = "frota/conflicts/" + conflict.id + "/resolve";
  const note = "Relógio do dispositivo adiantado";
  await fail(manager, path, 409, "POST", { mutationId: id(), action: "corrigir", km: 100500, note });
  await ok(manager, path, "POST", { mutationId: id(), action: "descartar", note });
  assert.equal((await ok(manager, vehiclePath(vehicle.id))).vehicle.odometer_km, 100000);
  const next = await ok(tireman, "frota/readings", "POST", {
    ...future, mutationId: id(), observedAt: new Date().toISOString(), km: 100100,
  });
  assert.equal(next.state, "registrada");
  assert.equal((await ok(manager, vehiclePath(vehicle.id))).vehicle.odometer_km, 100100);
});

test("Central respeita perfil, empresa e agregação sem paginação", async () => {
  await fail(driver, "frota/summary", 403);
  for (const cookie of [manager, other, tireman, finance]) {
    const summary = await ok(cookie, "frota/summary");
    assert.equal(summary.vehicles, (await ok(cookie, "frota/vehicles")).rows.length);
    assert.equal(summary.tires, summary.mounted + summary.storage + summary.retreading + summary.discarded);
    assert.equal("finance" in summary, cookie !== tireman);
    assert.equal("conflicts" in summary, cookie !== finance);
    if (summary.finance) {
      const { rows } = await ok(cookie, "frota/costs");
      assert.equal(summary.finance.approved, rows.reduce((v:number, r:any) => v + (r.state === "aprovado" ? r.cost_cents : 0), 0));
    }
  }
});

test("Central inclui estoques acima de 200 e pondera o CPK pela rodagem",async()=>{
  const before=await ok(manager,"frota/summary");
  const {tenant,branch}=await ok(manager,"me");
  const rows=(await ok(manager,"frota/tires")).rows;
  assert.equal(rows.length,before.tires);
  const eligible=rows.filter((r:any)=>r.km>0&&!r.unverified&&!r.km_incomplete);
  const distance=eligible.reduce((acc:number,r:any)=>acc+r.km,0);
  const cost=eligible.reduce((acc:number,r:any)=>acc+r.cost,0);
  assert.equal(before.finance.cpk,distance?Math.round(cost*1000/distance):null);
  assert.equal(before.finance.eligible,eligible.length);
  assert.equal(before.finance.includedCost,cost);
  assert.equal(before.finance.unpaid,eligible.filter((r:any)=>!r.cost).length);
  await admin.query(`with added as (
    insert into tires (tenant,branch,fire_number,model,size)
    select $1,$2,'VOLUME-'||n,$3,$4 from generate_series(1,201) n returning tenant,id)
    insert into tire_lives(tenant,tire,life) select tenant,id,0 from added`,[tenant,branch,model,size]);
  assert.equal((await ok(manager,"frota/tires")).rows.length,200);
  const firstPage=await ok(manager,"frota/tires?q=VOLUME-&risk=none&sort=fire_number&direction=desc");
  const secondPage=await ok(manager,"frota/tires?q=VOLUME-&risk=none&sort=fire_number&direction=desc&page=2");
  assert.equal(firstPage.total,201);
  assert.equal(secondPage.rows.length,1);
  assert.equal(new Set([...firstPage.rows,...secondPage.rows].map(r=>r.id)).size,201);
  assert.equal((await ok(other,"frota/tires?q=VOLUME-")).total,0);
  await fail(manager,"frota/tires?page=0",422);
  await fail(manager,"frota/tires?sort=cost",422);
  const after=await ok(manager,"frota/summary");
  await fail(tireman,"frota/cpk-basis",403);
  await fail(manager,"frota/cpk-basis?page=0",422);
  const basis=await ok(manager,"frota/cpk-basis");
  assert.deepEqual([basis.cpk,basis.eligible,basis.amount,basis.distance,basis.total],
    [after.finance.cpk,eligible.length,cost,distance,after.tires]);
  const excluded=await ok(manager,"frota/cpk-basis?group=excluidos");
  assert.equal(excluded.matches,after.tires-eligible.length);
  assert.ok(excluded.rows.every((r:{basis:string})=>r.basis!=="incluido"));
  assert.equal(excluded.cpk,basis.cpk);
  const outside=await ok(other,"frota/cpk-basis");
  const ids=new Set(basis.rows.map((r:{id:string})=>r.id));
  assert.ok(outside.rows.every((r:{id:string})=>!ids.has(r.id)));
  const nextPage=await ok(manager,"frota/cpk-basis?page=2");
  assert.equal(new Set([...basis.rows,...nextPage.rows].map(r=>r.id)).size,40);
  assert.equal(after.tires,before.tires+201);
  assert.equal(after.storage,before.storage+201);
  assert.equal(after.finance.cpk,before.finance.cpk);
});

test("Histórico por cursor: desempate, visibilidade de custos e isolamento de filial", async()=>{
  const t=await ok(manager,"frota/tires","POST",newTire("HIST-PAG"));
  const {tenant,branch,actor}=await ok(manager,"me");
  await admin.query(`insert into tire_movements(tenant,branch,tire,life,type,actor,reason)
    select $1,$2,$3,0,'conserto',$4,'Lote '||n from generate_series(1,101) n`,
    [tenant,branch,t.id,actor]);
  const path="frota/tires/"+t.id;
  const detail=await ok(manager,path);
  assert.equal(detail.movements.length,100);
  const next=path+"/history?kind=movements&before="+detail.nextMovement;
  const older=await ok(manager,next);
  assert.equal(older.next,null);
  assert.equal(older.rows.length,2);
  assert.equal(older.rows.at(-1).cost_cents,220000);
  assert.equal(new Set([...detail.movements,...older.rows].map(r=>r.id)).size,102);
  for(const row of (await ok(tireman,next)).rows)
    assert.ok(!("cost_cents" in row || "reversals" in row || "cost_state" in row));
  await fail(other,next,404);
  await fail(driver,next,403);
  await fail(manager,path+"/history?kind=movements",422);
});

const operationsPath="frota/operations";
const board=(cookie=manager)=>ok(cookie,operationsPath);
const act=(cookie:string,cmd:object)=>ok(cookie,operationsPath,"POST",{mutationId:id(),...cmd});
const deny=(cookie:string,cmd:object,status:number)=>fail(cookie,operationsPath,status,"POST",{mutationId:id(),...cmd});

test("Operações: escala concorrente, versão histórica, replay, evidência privada, revisão, técnico e custo",async()=>{
 const tech=await login("manutencao@rotaazul.example");
 const operator=(await ok(driver,"me")).actor;
 const assignee=(await ok(tech,"me")).actor;
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("OPE1A01"))).id;
 const profile={kind:"driver",operator,license:"00123456789",category:"E",name:"Condutor demo",expires:"2099-05-01",availability:"disponivel"};
 await deny(driver,profile,403);
 await deny(tech,profile,403);
 const person=(await act(manager,profile)).id;
 assert.ok(!JSON.stringify(await board()).includes(profile.license));
 const assign={kind:"assign",driver:person,vehicle};
 const responses=await Promise.all([id(),id()].map(mutationId=>request(manager,operationsPath,"POST",{...assign,mutationId})));
 assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
 const shift=(await responses.find(r=>r.ok)!.json()).id;
 assert.equal((await board(driver)).shifts[0].id,shift);
 assert.equal((await board(other)).shifts.length,0);
 await deny(manager,{...profile,id:person,version:1,availability:"inativo"},409);
 const model={kind:"template",name:"Pré rota",phase:"pre",questions:[{type:"sim",label:"Faróis",severity:"critica"},{type:"numero",label:"Nível",min:2,severity:"media"},{type:"texto",label:"Nota",severity:"baixa"}]};
 const template=(await act(manager,model)).id;
 const v1=(await board()).templates[0];
 const observedAt=new Date().toISOString();
 await act(manager,{...model,series:v1.series,version:1,name:"Pré rota II"});
 const sharp=(await import("sharp")).default;
 const photo=(await sharp({create:{width:8,height:8,channels:3,background:"white"}}).png().toBuffer()).toString("base64");
 const payload={kind:"check",mutationId:id(),target:vehicle,shift,template,observedAt,answers:[false,1,"teste"],issue:"",severity:"baixa",photo};
 await deny(driver,{...payload,photo:"not-an-image-123456"},422);
 assert.equal((await board()).checks.length,0);
 assert.match((await admin.query("select current_database() db")).rows[0].db,/^sw_test_[a-f0-9]{32}$/);
 await admin.query(`create function reject_check_receipt() returns trigger language plpgsql as $$
 begin
 if exists(select 1 from maintenance_orders where inspection=(new.result->>'id')::uuid) then raise exception 'rollback pós-ordem';end if;
 return new;end $$;
 create trigger reject_check after insert on receipts for each row when(new.id='${payload.mutationId}') execute function reject_check_receipt();`);
 try{
   await deny(driver,payload,500);
   const snapshot=await board();
   assert.equal(snapshot.orders.length,0);
   assert.equal(snapshot.checks.length,0);
 }finally{await admin.query("drop trigger reject_check on receipts; drop function reject_check_receipt()")}
 const [first,replay]=await Promise.all([act(driver,payload),act(driver,payload)]);
 assert.deepEqual(first,replay);
 await deny(driver,{...payload,mutationId:id()},409);
 await deny(driver,{...payload,issue:"diferente"},409);
 assert.equal((await board()).checks[0].template,template);
 const route=operationsPath+"/photo/"+first.id;
 assert.ok((await ok(driver,route)).data.startsWith("/9j"));
 for(const cookie of [other,finance,tech])await fail(cookie,route,404);
 const creator=await login("admin@rotaazul.example");
 const {member}=await ok(creator,"branches","POST",{name:"Unidade isolada"});
 const switched=await request(creator,"switch","POST",{member});
 const second=switched.headers.get("set-cookie")!.split(";")[0];
 await fail(second,route,404);
 assert.equal((await board(second)).drivers.length,0);
 await deny(second,assign,404);
 const review={kind:"review",id:first.id,decision:"aprovada",note:"Defeito confirmado"};
 await deny(driver,review,403);
 await act(manager,review);
 await deny(manager,review,409);
 const {orders}=await board();
 assert.equal(orders.length,1);
 const order=orders[0];
 assert.equal(order.severity,"critica");
 assert.equal(order.inspection,first.id);
 assert.equal((await board(tech)).orders.length,0);
 await act(manager,{kind:"delegate",id:order.id,version:1,assignee});
 const step=(version:number,next:string)=>({kind:"advance",version,next,id:order.id,report:"Ajustado"});
 await deny(tech,step(2,"execucao"),409);
 await act(tech,step(2,"entrada"));
 await act(tech,step(3,"execucao"));
 await act(tech,step(4,"revisao"));
 await deny(tech,step(5,"concluida"),403);
 await act(manager,{kind:"line",version:5,id:order.id,type:"peca",qty:2,cents:1575,name:"Lâmpada"});
 await act(manager,step(6,"concluida"));
 await deny(manager,step(7,"entrada"),409);
 assert.equal((await board(finance)).orders[0].cost,3150);
 assert.ok(!("cost" in (await board(driver)).orders[0]));
 const post=(await act(manager,{...model,phase:"pos",name:"Retorno"})).id;
 await deny(driver,{...payload,mutationId:id(),template:post},422);
 await act(manager,{kind:"release",id:shift});
 const previous=(await board()).templates.find((t:{id:string})=>t.id===post);
 const future=await act(manager,{...model,phase:"pos",name:"Retorno II",series:previous.series,version:1});
 await deny(driver,{...payload,mutationId:id(),template:future.id,observedAt:new Date().toISOString()},422);
 const {missing}=await import("../packages/contracts/operations");
 assert.deepEqual(missing(await board(driver)).map(({t})=>t.id),[post]);
 await act(driver,{...payload,mutationId:id(),template:post,observedAt:new Date().toISOString(),answers:[true,5,"ok"]});
 assert.equal((await board()).orders.length,1);
 assert.deepEqual(missing(await board(driver)),[]);
 await act(manager,{...profile,id:person,version:1,availability:"inativo"});
 await deny(manager,assign,409);
});

test("Preventiva: km e data disparam juntos uma única ordem por ciclo",async()=>{
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("PRE1A10"))).id;
 const service=(await act(manager,{kind:"service",name:"Óleo do motor"})).id;
 const plan=(await act(manager,{kind:"plan",vehicle,service,km:100,days:10})).id;
 await admin.query("update maintenance_plans set due_date=current_date-1 where id=$1",[plan]);
 await ok(manager,"frota/vehicles/"+vehicle+"/odometer","POST",{mutationId:id(),km:100100});
 const {preventiveSweep}=await import("../packages/db/preventive");
 await Promise.all([preventiveSweep(),...[manager,owner,manager].map(c=>act(c,{kind:"evaluate"}))]);
 const orders=(await board()).orders.filter((o:any)=>o.plan===plan);
 assert.equal(orders.length,1);
 const order=orders[0].id;
 await act(manager,{kind:"delegate",id:order,version:1,assignee:(await ok(manager,"me")).actor});
 for(const [idx,next] of ["entrada","execucao","revisao","concluida"].entries())
 await act(manager,{kind:"advance",version:idx+2,id:order,next,report:"Feito"});
 const fresh=(await board()).plans[0];
 assert.equal(fresh.cycle,2);assert.equal(fresh.due_km,100200);assert.equal(fresh.due,false);
});

test("Escala: CNH, edição concorrente, bloqueios independentes e isolamento das ordens", async()=>{
 const tech=await login("manutencao@rotaazul.example");
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("BLO2A09"))).id;
 const profile={kind:"driver",operator:null,license:"00345678901",category:"D",name:"Condutor da filial",expires:"2020-01-01",availability:"disponivel"};
 const person=(await act(manager,profile)).id;
 const bind={kind:"assign",driver:person,vehicle};
 await deny(manager,bind,409);
 const update={...profile,id:person,version:1,expires:"2099-12-01"};
 await act(manager,update);
 await deny(manager,update,409);
 const repair={kind:"repair",vehicle,title:"Reparo imediato",severity:"critica",scheduled:"2026-01-01"};
 for(const who of [driver,tech,finance]) await deny(who,repair,403);
 await deny(other,repair,404);
 const first=await act(manager,repair);
 const second=await act(manager,{...repair,title:"Segunda intervenção"});
 await deny(manager,bind,409);
 const assignee=(await ok(tech,"me")).actor;
 for(const order of [first,second]){
   const step={kind:"advance",id:order.id,version:1,next:"entrada"};
   await deny(tech,step,404);
   await act(manager,{kind:"delegate",id:order.id,version:1,assignee});
   for(const [index,next] of ["entrada","execucao","revisao","concluida"].entries())
     await act(index===3?manager:tech,{...step,version:index+2,next,report:"Liberado"});
   if(order===first)await deny(manager,bind,409);
 }
 const trip=await act(manager,bind);
 await act(manager,{kind:"release",id:trip.id});
 await fail(shop,operationsPath,403);
 await fail(tireman,operationsPath,403);
 assert.deepEqual((await ok(tech,"resources")).services,[]);
});

const supplyPath="frota/supplies"
const sendSupply=(data:object,cookie=manager)=>ok(cookie,supplyPath,"POST",{mutationId:id(),...data})
const rejectSupply=(data:object,status:number,cookie=manager)=>fail(cookie,supplyPath,status,"POST",{mutationId:id(),...data})
test("Suprimentos: recebimento parcial concorrente, saldo, reserva, baixa na OS e escopo",async()=>{
 const depot=(await sendSupply({kind:"depot",name:"Sul"})).id
 const item=(await sendSupply({kind:"item",name:"Filtro",category:"peca",minimum:3})).id
 const vendor=(await sendSupply({kind:"vendor",name:"Peças"})).id
 const data={item,depot,qty:4,cents:1234}
 const buy={kind:"buy",vendor,...data}
 await rejectSupply(buy,403,finance)
 await rejectSupply(buy,404,other)
 for(const role of [driver,shop,tireman])await fail(role,supplyPath,403)
 const p=await sendSupply(buy)
 const receipt={kind:"receive",id:p.id,qty:2}
 await rejectSupply(receipt,409)
 await rejectSupply({kind:"approve",id:p.id},409)
 await sendSupply({kind:"approve",id:p.id},finance)
 const key=id()
 const replay=await Promise.all([1,2].map(()=>sendSupply({...receipt,mutationId:key})))
 assert.deepEqual(replay[0],replay[1])
 async function race(cmd:object){
 const r=await Promise.all([1,2].map(()=>request(manager,supplyPath,"POST",{mutationId:id(),...cmd})))
 assert.deepEqual(r.map(x=>x.status).sort(),[201,409])
 }
 await race(receipt)
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("SUP1A05"))).id
 const order=(await act(manager,{kind:"repair",vehicle,title:"Filtro",severity:"media",scheduled:"2026-12-01"})).id
 await sendSupply({kind:"reserve",order,item,depot,qty:2})
 await race({...data,kind:"out",qty:2})
 await rejectSupply({...data,kind:"consume",order,qty:3},409)
 await race({...data,kind:"consume",order,qty:2})
 const view=await ok(finance,supplyPath)
 assert.equal(view.balances[0].qty,0)
 assert.equal(view.balances[0].held,0)
 assert.equal(view.purchases[0].received,4)
 assert.equal(view.entries.length,5)
 assert.equal((await board()).orders.find((x:any)=>x.id===order).cost,2468)
 assert.equal((await ok(other,supplyPath)).entries.length,0)
})
test("Abastecimento: escala, reenvio, anexo privado, sequência financeira e hodômetro",async()=>{
 const person=(await board()).drivers.find((x:any)=>x.name==="Condutor demo")
 const operator=(await ok(driver,"me")).actor
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("SUP1A06"))).id
 await act(manager,{kind:"driver",operator,license:"00123456789",category:"E",name:person.name,expires:"2099-05-01",availability:"disponivel",id:person.id,version:person.version})
 const shift=(await act(manager,{kind:"assign",driver:person.id,vehicle})).id
 const sharp=(await import("sharp")).default
 const photo=(await sharp({create:{width:8,height:8,channels:3,background:"white"}}).png().toBuffer()).toString("base64")
 const f={mutationId:id(),kind:"fuel",target:vehicle,shift,observedAt:new Date().toISOString(),km:100010,cents:50000,ml:100000,receipt:"234",supplier:"Posto",full:true,photo}
 await rejectSupply({...f,target:id()},422,driver)
 const [r,replay]=await Promise.all([sendSupply(f,driver),sendSupply(f,driver)])
 assert.deepEqual(r,replay)
 await rejectSupply({...f,mutationId:id()},409,driver)
 const path=supplyPath+"/proof/"+r.id
 assert.ok((await ok(finance,path)).data)
 await fail(other,path,404)
 await fail(driver,path,403)
 const review={kind:"reviewFuel",id:r.id,state:"conciliado"}
 await rejectSupply(review,409)
 await rejectSupply(review,403,driver)
 await sendSupply({...review,state:"aprovado"})
 await sendSupply(review,finance)
 const bad=await sendSupply({...f,mutationId:id(),km:99990,observedAt:new Date().toISOString(),receipt:"235"},driver)
 await rejectSupply({...review,id:bad.id,state:"aprovado"},409)
 await sendSupply({...review,id:bad.id,state:"rejeitado"})
 for(const [index,delta] of [0,100,300].entries()){
 const next=await sendSupply({...f,mutationId:id(),observedAt:new Date().toISOString(),receipt:"BI"+index,km:100020+delta,ml:index===1?20000:80000,full:index!==1},driver)
 await sendSupply({...review,id:next.id,state:"aprovado"})
 if(index===2)assert.equal((await ok(finance,"frota/intelligence?report=fuel&vehicle="+vehicle+period4())).total,0)
 await sendSupply({...review,id:next.id},finance)
 }
 const fuel=await ok(finance,"frota/intelligence?report=fuel&vehicle="+vehicle+period4())
 assert.equal(fuel.rows.length,1)
 assert.deepEqual(fuel.rows[0].slice(2,6),[300,100,1000,3])
})
test("Consumo considera parciais e exclui intervalos incompletos, pendentes e regressões",async()=>{
 const {intervals}=await import("../packages/contracts/supplies")
 const f=(n:number,full=true,state="conciliado")=>({id:id(),vehicle:"A",plate:"A",observed:new Date(n*1000).toISOString(),km:n*100,ml:10000,cents:5000,full,state,receipt:"1",supplier:"A",proof:false})
 const rows=intervals([f(4,false),f(2,false),f(3),f(1)])
 assert.deepEqual(rows.map(x=>[x.km,x.ml,x.cents]),[[200,20000,10000]])
 for(const middle of [f(2,false,"pendente"),{...f(2,false),km:100}])assert.equal(intervals([f(1),middle,f(3)]).length,0)
})

const period4=()=>{const day=new Date().toISOString().slice(0,10);return "&from="+new Date(Date.now()-30*86400000).toISOString().slice(0,10)+"&to="+day}
test("BI · escopo da filial, relatórios e formatos protegidos",async()=>{
 const path="frota/intelligence?report="
 for(const report of ["fleet","costs","fuel","maintenance","checks","stock","tires","cpk","allocation","attribution","readings","suppliers"]){
 const r=await ok(manager,path+report+period4())
 for(const row of r.rows)assert.equal(row.length,r.columns.length)
 }
 for(const who of [tireman,driver,shop])await fail(who,path+"fleet"+period4(),403)
 await fail(finance,path+"checks"+period4(),403)
 await fail(manager,path+"fleet"+period4()+"&unit="+(await ok(other,"me")).branch,403)
 await fail(manager,path+"fleet"+period4()+"&vehicle="+id(),404)
 await fail(manager,path+"cpk"+period4()+"&group=plate",422)
 for(const fmt of ["pdf","xlsx"]){
 const url="frota/intelligence/"+fmt+"?report=readings"+period4()
 await fail(driver,url,403)
 const r=await request(manager,url)
 assert.equal(r.status,200)
 const bytes=Buffer.from(await r.arrayBuffer())
 assert.equal(bytes.subarray(0,2).toString(),fmt==="pdf"?"%P":"PK")
 }
})
test("BI · aprovação tardia, maiores restos e dois veículos históricos",async(context)=>{
 const t=await ok(manager,"frota/tires","POST",newTire("BI-CENT",10001))
 let version=t.version
 for(const plate of ["BIX4A10","BIX4A11"]){
 const v=await ok(manager,"frota/vehicles","POST",newVehicle(plate))
 for(const cmd of [move(version,"montagem",{vehicle:v.id,position:"1E",odometerKm:100000}),move(version+1,"retirada",{odometerKm:101000})]){
 version=(await ok(manager,movementPath(t.id),"POST",cmd)).version
 }}
 await ok(manager,movementPath(t.id),"POST",move(version,"descarte",{reason:"fim da vida"}))
 const shares=async()=> (await ok(manager,"frota/intelligence?report=allocation"+period4())).rows.filter((r:any)=>r[1]==="BI-CENT")
 assert.equal((await shares()).length,0)
 await approve(t.id)
 const items=await shares()
 assert.deepEqual(items.map((r:any)=>r[0]).sort(),["BIX4A10","BIX4A11"])
 assert.deepEqual(items.map((r:any)=>Math.round(r[6]*100)).sort(),[5000,5001])
 const matched=await ok(manager,"frota/intelligence?report=cpk&group=peerModel"+period4());
 assert.ok(matched.rows.some((r:any)=>r[0].includes("Vida 0") && r[2]>0));
 const recap=await ok(manager,"frota/intelligence?report=cpk&group=peerRetreader"+period4());
 assert.ok(recap.rows.every((r:any)=>!r[0].includes("Vida 0")));
 const byFire=await ok(manager,"frota/intelligence?report=cpk&group=fire"+period4())
 assert.equal(byFire.rows.find((r:any)=>r[0]==="BI-CENT")[7],0.05001)
 assert.doesNotMatch(JSON.stringify(await ok(other,"frota/intelligence?report=allocation"+period4())),/BI-CENT/)
 await context.test("Exportações mantêm critérios, total e centavos do rateio aprovado", checkExports)
})
async function checkExports() {
  const period = period4();
  for (const report of Object.keys(reports)) {
    const query = "?report=" + report + period;
    const view = await ok(manager, "frota/intelligence" + query);
    async function download(format: string) {
      const response = await request(manager, "frota/intelligence/" + format + query);
      assert.equal(response.status, 200, report + " " + format);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      return Buffer.from(await response.arrayBuffer());
    }
    const [indicators, criteria] = await readBook(await download("xlsx"));
    assert.deepEqual(indicators.data[0], view.columns);
    assert.equal(indicators.data.length - 1, view.total);
    assert.deepEqual(criteria.data[1], ["Seleção", view.scope]);
    assert.deepEqual(criteria.data[2], ["Método", view.definition]);
    assert.deepEqual(criteria.data[3], ["Registros", view.total]);
    const pdf = execFileSync("pdftotext", ["-", "-"], {
      input: await download("pdf"), encoding: "utf8",
    });
    assert.ok(pdf.includes(view.title), report);
    assert.ok(pdf.includes(view.total + " registros"), report);
    if (report === "allocation") {
      const amounts = indicators.data.filter(row => row[1] === "BI-CENT").map(row => row[6]);
      assert.deepEqual(amounts.sort(), [50, 50.01]);
      assert.match(pdf, /BIX4A10/);
      assert.match(pdf, /BIX4A11/);
      assert.match(pdf, /50,01/);
    }
  }
}

test("BI · rateio por posição usa hodômetro válido e recorre ao tempo sem marca",async()=>{
 const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms))
 const rowsFor=async(fire:string)=>(await ok(manager,"frota/intelligence?report=attribution"+period4())).rows.filter((r:any)=>r[1]===fire)
 const odometerVehicle=await ok(manager,"frota/vehicles","POST",newVehicle("ATR1A10",100000))
 const odometerTire=await ok(manager,"frota/tires","POST",newTire("ATRIB-ODO",10001))
 let version=odometerTire.version
 version=(await ok(tireman,movementPath(odometerTire.id),"POST",move(version,"montagem",{vehicle:odometerVehicle.id,position:"1E",odometerKm:100000}))).version
 await pause(5)
 version=(await ok(tireman,movementPath(odometerTire.id),"POST",move(version,"rodizio",{position:"1D",odometerKm:100400}))).version
 await pause(5)
 version=(await ok(tireman,movementPath(odometerTire.id),"POST",move(version,"retirada",{odometerKm:101000}))).version
 await ok(manager,movementPath(odometerTire.id),"POST",move(version,"descarte",{reason:"Fim da vida"}))
 assert.equal((await rowsFor("ATRIB-ODO")).length,0)
 await approve(odometerTire.id,finance)
 const byOdometer=await rowsFor("ATRIB-ODO")
 assert.deepEqual(
  byOdometer.map((r:any)=>[r[3],r[6],Math.round(r[7]*100),r[9]]).sort(),
  [["1D",600,6001,"Hodômetro"],["1E",400,4000,"Hodômetro"]],
 )
 assert.ok(byOdometer.every((r:any)=>r[4]&&r[5]))
 assert.equal(byOdometer.reduce((n:number,r:any)=>n+r[6],0),1000)
 assert.equal(byOdometer.reduce((n:number,r:any)=>n+Math.round(r[7]*100),0),10001)
 const timeVehicle=await ok(manager,"frota/vehicles","POST",newVehicle("ATR1A11",50000))
 const timeTire=await ok(manager,"frota/tires","POST",newTire("ATRIB-TEMPO",1001))
 let second=timeTire.version
 second=(await ok(tireman,movementPath(timeTire.id),"POST",move(second,"montagem",{vehicle:timeVehicle.id,position:"2EE",odometerKm:50000}))).version
 await pause(25)
 second=(await ok(tireman,movementPath(timeTire.id),"POST",move(second,"rodizio",{position:"2EI"}))).version
 await pause(45)
 second=(await ok(tireman,movementPath(timeTire.id),"POST",move(second,"retirada",{odometerKm:51000}))).version
 await ok(manager,movementPath(timeTire.id),"POST",move(second,"descarte",{reason:"Fim da vida"}))
 await approve(timeTire.id,finance)
 const byTime=await rowsFor("ATRIB-TEMPO")
 assert.equal(byTime.length,2)
 assert.deepEqual(byTime.map((r:any)=>r[9]),["Tempo","Tempo"])
 assert.equal(byTime.reduce((n:number,r:any)=>n+r[6],0),1000)
 assert.equal(byTime.reduce((n:number,r:any)=>n+Math.round(r[7]*100),0),1001)
 assert.ok(byTime.every((r:any)=>r[6]>0&&r[7]>0))
 const raw=(await admin.query(
  "select seq,position,start_at,end_at,km,allocated,source,round(extract(epoch from (end_at-start_at))*1000000)::bigint duration_us from bi_position_allocations where tire=$1 order by seq",
  [timeTire.id],
 )).rows
 assert.deepEqual(raw.map(r=>[Number(r.seq),r.position,r.source]),[[1,"2EE","Tempo"],[2,"2EI","Tempo"]])
 const durations=raw.map(r=>BigInt(r.duration_us))
 const total=durations[0]+durations[1]
 assert.ok(total>0n)
 const kmBase=durations.map(d=>Number(1000n*d/total))
 const kmRemainder=durations.map((d,i)=>({i,rem:1000n*d-BigInt(kmBase[i])*total}))
 const kmExtra=1000-kmBase.reduce((a,b)=>a+b,0)
 kmRemainder.sort((a,b)=>(b.rem>a.rem?1:b.rem<a.rem?-1:0)||a.i-b.i)
 for(let j=0;j<kmExtra;j++)kmBase[kmRemainder[j].i]++
 assert.deepEqual(raw.map(r=>r.km),kmBase)
 const centsBase=kmBase.map(k=>Math.floor(1001*k/1000))
 const centsRemainder=kmBase.map((k,i)=>({i,rem:1001*k-centsBase[i]*1000}))
 const centsExtra=1001-centsBase.reduce((a,b)=>a+b,0)
 centsRemainder.sort((a,b)=>b.rem-a.rem||a.i-b.i)
 for(let j=0;j<centsExtra;j++)centsBase[centsRemainder[j].i]++
 assert.deepEqual(raw.map(r=>r.allocated),centsBase)
 assert.doesNotMatch(JSON.stringify(await ok(other,"frota/intelligence?report=attribution"+period4())),/ATRIB-/)
})
test("BI · alertas pessoais, reprocessamento simultâneo e leitura",async()=>{
 const path="frota/signals", evaluate={action:"evaluate",mutationId:id()}
 await fail(driver,path,403)
 await fail(finance,path,403)
 const post=(c:any)=>ok(manager,path,"POST",c)
 const [first,replay]=await Promise.all([post(evaluate),post(evaluate)])
 assert.deepEqual(first,replay)
 const results=await Promise.all([post({...evaluate,mutationId:id()}),post({...evaluate,mutationId:id()})])
 assert.ok(results.every(x=>x.changed===0))
 const list=await ok(manager,path)
 assert.ok(list.unread>0)
 const read={action:"read",mutationId:id(),id:list.rows[0].id}
 await fail(other,path,404,"POST",read)
 await fail(owner,path,404,"POST",read)
 await post(read);await post(read)
 assert.equal((await ok(manager,path)).unread,list.unread-1)
 await post({action:"configure",rules:{...list.rules,muted:["cost","groove"]},mutationId:id()})
 assert.ok((await ok(manager,path+"?history=1")).rows.length)
 assert.equal((await ok(other,path)).rows.length,0)
})

test("BI · estorno concorrente de entrada e saída, repetição, saldo e auditoria",async()=>{
 const depot=(await sendSupply({kind:"depot",name:"Estorno"})).id
 const item=(await sendSupply({kind:"item",name:"Rolamento avulso",category:"peca",minimum:0})).id
 const path=supplyPath+"/reversals", data={depot,item,qty:5,cents:150}
 const entry=(await sendSupply({...data,kind:"in"})).id
 const out=(await sendSupply({...data,kind:"out",qty:2})).id
 const undo={mutationId:id(),entry,reason:"Ajuste da nota"}
 await fail(finance,path,403,"POST",undo)
 await fail(other,path,404,"POST",undo)
 await fail(manager,path,409,"POST",undo)
 const cmd={...undo,entry:out,mutationId:id()}
 const [a,b]=await Promise.all([ok(manager,path,"POST",cmd),ok(manager,path,"POST",cmd)])
 assert.deepEqual(a,b)
 await fail(manager,path,409,"POST",{...undo,entry:a.id,mutationId:id()})
 const race=await Promise.all([undo,{...undo,mutationId:id()}].map(x=>request(manager,path,"POST",x)))
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
 const view=await ok(manager,supplyPath)
 assert.equal(view.balances.find((b:any)=>b.item===item&&b.depot===depot).qty,0)
 const events=view.entries.filter((e:any)=>e.item===item)
 assert.equal(events.length,4)
 assert.equal(events.reduce((n:number,e:any)=>n+e.qty*e.cents,0),0)
 assert.equal((await admin.query("select count(*)::int n from audit where action='suprimentos.estorno' and resource=$1",[a.id])).rows[0].n,1)
})

test("Suprimentos · separação de funções, página por depósito e compensação da compra e da OS",async()=>{
 const buyer=await login("compras@rotaazul.example"), clerk=await login("deposito@rotaazul.example")
 const item=(await sendSupply({kind:"item",name:"Bucha de teste",category:"peca",minimum:1})).id
 const depot=(await sendSupply({kind:"depot",name:"Oficina de testes"})).id
 const vendor=(await sendSupply({kind:"vendor",name:"Buchas Demo"},buyer)).id
 const data={item,depot,qty:3,cents:543}
 const buy={kind:"buy",vendor,...data}
 await rejectSupply(buy,403,clerk)
 const p=await sendSupply(buy,buyer)
 const approve={kind:"approve",id:p.id},receive={kind:"receive",id:p.id,qty:3}
 for(const cookie of [buyer,clerk]){
  await rejectSupply(approve,403,cookie)
  assert.equal((await ok(cookie,supplyPath)).fills.length,0)
  await fail(cookie,"frota/signals",403)
 }
 await sendSupply(approve,finance)
 await rejectSupply(receive,403,buyer)
 const entry=(await sendSupply(receive,clerk)).id
 const history=supplyPath+"/entries?item="+item+"&depot="+depot+"&page=0"
 assert.equal((await ok(clerk,history)).rows[0].cents,null)
 assert.equal((await ok(other,history)).rows.length,0)
 const vehicle=(await ok(manager,"frota/vehicles","POST",newVehicle("EST1A05"))).id
 const order=(await act(manager,{kind:"repair",vehicle,title:"Troca de buchas",severity:"media",scheduled:"2026-12-01"})).id
 await rejectSupply({kind:"reserve",order,item,depot,qty:3},403,buyer)
 await sendSupply({kind:"reserve",order,item,depot,qty:3},clerk)
 await sendSupply({kind:"release",order,item,depot,qty:1},clerk)
 await sendSupply({kind:"reserve",order,item,depot,qty:1},clerk)
 await rejectSupply({kind:"consume",order,...data},403,clerk)
 const used=await sendSupply({kind:"consume",order,...data})
 const path=supplyPath+"/reversals",cmd={entry,reason:"Devolução da compra",mutationId:id()}
 await fail(manager,path,409,"POST",cmd)
 await fail(clerk,path,403,"POST",cmd)
 const race=await Promise.all([1,2].map(()=>request(manager,path,"POST",{...cmd,entry:used.id,mutationId:id()})))
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
 const os=(await board()).orders.find((x:any)=>x.id===order)
 assert.equal(os.cost,0)
 assert.equal(os.lines.length,2)
 await ok(manager,path,"POST",cmd)
 await ok(manager,path,"POST",cmd)
 assert.equal((await ok(manager,supplyPath)).purchases.find((x:any)=>x.id===p.id).received,0)
 assert.equal((await ok(manager,history)).rows.reduce((n:number,e:any)=>n+e.cents*e.qty,0),0)
})
test("Combustível · concorrência, compensação exata e escopo",async()=>{
 const f=(await ok(manager,supplyPath)).fills.find((x:any)=>x.state==="conciliado")
 const path=supplyPath+"/reversals",cmd={entry:f.id,fuel:true,reason:"Documento incorreto",mutationId:id()}
 await fail(other,path,404,"POST",cmd)
 await fail(finance,path,403,"POST",cmd)
 const race=await Promise.all([cmd,{...cmd,mutationId:id()}].map(x=>request(manager,path,"POST",x)))
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
 assert.deepEqual((await admin.query("select cents,ml from fuel_reversals where original=$1",[f.id])).rows,[{cents:-f.cents,ml:-f.ml}])
 assert.equal((await ok(manager,supplyPath)).fills.find((x:any)=>x.id===f.id).state,"estornado")
})
test("Alertas · worker sem sessão, roteamento, exclusão mútua e recuperação de falha",async()=>{
 const {signalSweep}=await import("../packages/db/signals")
 const path="frota/signals",m=(await ok(manager,"me")).actor
 const route={action:"route",code:"stock",destination:m,mutationId:id()}
 await fail(manager,path,403,"POST",route)
 await fail(owner,path,422,"POST",{...route,destination:(await ok(other,"me")).actor})
 await ok(owner,path,"POST",route)
 await Promise.all([signalSweep(),signalSweep()])
 const active=async()=> (await admin.query("select distinct actor from bi_inbox where code='stock' and resolved is null and branch=(select branch from memberships where actor=$1 and active limit 1)",[m])).rows
 assert.deepEqual(await active(),[{actor:m}])
 assert.equal((await admin.query("select count(*)::int n from audit where action='intelligence.sweep' and actor=$1",[m])).rows[0].n,1)
 const r=(await ok(manager,path)).rules
 await admin.query("update bi_rules set config='{}' where actor=$1",[m])
 await admin.query("update bi_jobs set due=now() where actor=$1",[m])
 await signalSweep()
 await signalSweep()
 assert.equal((await admin.query("select failures from bi_jobs where actor=$1",[m])).rows[0].failures,1)
 await admin.query("update bi_rules set config=$2 where actor=$1",[m,r])
 await ok(owner,path,"POST",{...route,destination:"admin",mutationId:id()})
 await admin.query("update bi_jobs set due=now()")
 await signalSweep()
 assert.equal((await ok(manager,path)).job.failures,0)
 assert.deepEqual(await active(),[{actor:(await ok(owner,"me")).actor}])
})

test("Plataforma · identidade separada, contrato, onboarding, limite global, suporte e recuperação",async(t)=>{
 const path="platform"
 await fail(owner,path,401)
 const auth={email:"owner@test.example",password:process.env.DEMO_PASSWORD,code:process.env.TEST_OPERATOR_CODE}
 const response=await request("",path+"/login","POST",auth)
 assert.equal(response.status,201)
 const staff=response.headers.get("set-cookie")!.split(";")[0]
 await fail("",path+"/login",401,"POST",auth)
 await fail(staff,"frota/vehicles",401)
 const intake="platform/demonstrations";
 const demo={contact:"Equipe",company:"Frota Demo",email:"demo@test.example",subject:"Demonstração",fleet:"11–50",consent:true,website:""};
 await fail("",intake,401);
 await fail(manager,intake,401);
 await fail("",intake,422,"POST",{...demo,consent:false});
 await fail("",intake,422,"POST",{...demo,website:"spam"});
 await fail("",intake,422,"POST",{...demo,email:"inválido"});
 await Promise.all(Array.from({length:5},()=>ok("",intake,"POST",demo)));
 await fail("",intake,429,"POST",demo);
 assert.equal((await pool.query("select * from demo_requests")).rowCount,0);
 const leads=await ok(staff,intake);
 assert.equal(leads.rows.length,1);
 assert.equal(leads.rows[0].company,demo.company);
 assert.equal((await ok(staff,path)).events[0].kind,"demoRead");
 const send=(input:object)=>ok(staff,path,"POST",{mutationId:id(),...input})
 const planData={kind:"plan",name:"Teste anual",capacity:2,days:10,monthly:null,intelligence:false,mutationId:id()}
 const [plan,replay]=await Promise.all([send(planData),send(planData)])
 assert.deepEqual(plan,replay)
 await fail(staff,path,409,"POST",{...planData,capacity:99})
 const next=await send({...planData,mutationId:id(),capacity:4,intelligence:true})
 assert.equal(next.version,2)
 const email="responsavel@piloto.example"
 const create={kind:"create",plan:plan.id,slug:"piloto",email,name:"Operação piloto",unit:"Base piloto"}
 const client=await send(create)
 const {tenant,branch}=client
 const redeem={tenant,branch,name:"Responsável",password:auth.password,token:client.token}
 const accept="invitations/accept"
 await fail("",accept,403,"POST",{...redeem,branch:id()})
 await admin.query("update invitations set expires_at=now() where id=$1",[client.id])
 await fail("",accept,403,"POST",redeem)
 const fresh=await send({kind:"invite",tenant,branch,email})
 const signup={...redeem,token:fresh.token}
 await ok("",accept,"POST",signup)
 await fail("",accept,403,"POST",signup)
 await fail(staff,path,403,"POST",{kind:"invite",tenant,branch,email,mutationId:id()})
 const user=await login(email)
 await fail(user,path,401)
 await fail(staff,path,403,"POST",{kind:"unit",tenant,name:"Filial inválida",email:"admin@rotaazul.example",mutationId:id()})
 const unit=await send({kind:"unit",tenant,name:"Filial teste",email})
 await ok("","invitations/accept","POST",{...redeem,branch:unit.branch,token:unit.token})
 const state={kind:"unitState",tenant,branch:unit.branch,reason:"Teste de isolamento"}
 await send({...state,active:false})
 assert.equal((await ok(user,"me")).memberships.length,1)
 await send({...state,active:true})
 assert.equal((await ok(user,"me")).memberships.length,2)
 await admin.query("update subscriptions set trial_end=now()-interval '1 second' where tenant=$1",[tenant])
 await fail(user,"me",401)
 await admin.query("update subscriptions set trial_end=now()+interval '10 days' where tenant=$1",[tenant])
 await fail(user,"frota/intelligence?report=fleet"+period4(),403)
 await fail(manager,"activation",403)
 const vehicle=(n:number)=>newVehicle("TMP5A0"+n)
 const batch={kind:"vehicles",rows:[vehicle(1),vehicle(2),vehicle(3)],mutationId:id()}
 await fail(user,"activation",409,"POST",batch)
 assert.equal((await ok(user,"frota/vehicles")).rows.length,0)
 const r=await Promise.all([1,2,3].map(n=>request(user,"frota/vehicles","POST",vehicle(n))))
 assert.deepEqual(r.map(x=>x.status).sort(),[201,201,409])
 assert.equal((await ok(user,"activation")).contract.used,2)
 const otherBranch=(await ok(user,"me")).memberships.find((x:any)=>x.unit==="Filial teste")
 const visitor=await login(email)
 const visitorDevice=(await ok(visitor,"activation/devices")).find((d:any)=>d.current)
 const switchRes=await request(visitor,"switch","POST",{member:otherBranch.id})
 assert.equal(switchRes.status,201)
 const newCookie=switchRes.headers.get("set-cookie")!.split(";")[0]
 const sameDevice=(await ok(newCookie,"activation/devices")).find((d:any)=>d.current)
 assert.equal(sameDevice.id,visitorDevice.id)
 assert.equal(sameDevice.issued,visitorDevice.issued)
 assert.equal(sameDevice.expires_at,visitorDevice.expires_at)
 await fail(visitor,"me",401)
 assert.equal((await ok(newCookie,"frota/vehicles")).rows.length,0)
 await fail(newCookie,"frota/vehicles",409,"POST",vehicle(4))
 await ok(user,"activation/revoke","POST",{id:visitorDevice.id})
 await fail(newCookie,"me",401)
 assert.equal((await ok(manager,"frota/vehicles")).rows.some((v:any)=>v.plate.startsWith("TMP5A")),false)
 const reason="Solicitação verificada pelo gestor"
 await ok(user,"activation","POST",{kind:"support",reason,minutes:15,mutationId:id()})
 const grant=(await ok(user,"activation")).grants[0].id
 const diagnosis={kind:"diagnosis",grant,tenant,reason}
 assert.deepEqual(Object.keys((await send(diagnosis)).counts).sort(),["conflicts","failures"])
 await fail(staff,path,403,"POST",{...diagnosis,tenant:(await ok(owner,"me")).tenant,mutationId:id()})
 await ok(user,"activation","POST",{kind:"stop",id:grant,mutationId:id()})
 await fail(staff,path,403,"POST",{...diagnosis,mutationId:id()})
 await ok(user,"activation","POST",{kind:"support",reason,minutes:5,mutationId:id()})
 const expired=(await ok(user,"activation")).grants[0].id
 await admin.query("update support_grants set expires_at=now() where id=$1",[expired])
 await fail(staff,path,403,"POST",{...diagnosis,grant:expired,mutationId:id()})
 const suggestion=await ok(user,"frota/catalog/brands","POST",{name:"Teste homologado"})
 const visible=async()=> (await ok(manager,"frota/catalog")).brands.some((v:any)=>v.id===suggestion.id)
 assert.equal(await visible(),false)
 await send({kind:"moderate",id:suggestion.id,approve:true,reason})
 assert.equal(await visible(),true)
 const publishedSize=await send({kind:"publish",category:"sizes",name:"315/80 R22.5"})
 const publishedModel=await send({kind:"publish",category:"models",name:"X Multi Z",brand:suggestion.id})
 const publishedRetreader=await send({kind:"publish",category:"retreaders",name:"Recapadora Homologada"})
 const publishedCatalog=await ok(manager,"frota/catalog")
 assert.ok(publishedCatalog.sizes.some((v:any)=>v.id===publishedSize.id))
 assert.ok(publishedCatalog.models.some((v:any)=>v.id===publishedModel.id))
 assert.ok(publishedCatalog.retreaders.some((v:any)=>v.id===publishedRetreader.id))
 const contract={kind:"contract",tenant,revision:1,status:"suspensa",reason,plan:next.id}
 await send(contract)
 await fail(user,"me",401)
 await fail("", "login",403,"POST",{email,password:auth.password})
 await send({...contract,status:"ativa",revision:2})
 await fail(user,"me",401)
 const back=await login(email)
 await ok(back,"frota/intelligence?report=fleet"+period4())
 const second=await login(email)
 const device=(await ok(back,"activation/devices")).find((x:any)=>!x.current)
 await ok(back,"activation/revoke","POST",{id:device.id})
 await fail(second,"me",401)
 const discardedKey=await ok(back,"activation/key","POST",{password:auth.password})
 const key=await ok(back,"activation/key","POST",{password:auth.password})
 await fail("","activation/recover",403,"POST",{token:discardedKey.token,password:id()})
 const reset={token:key.token,password:id()}
 await admin.query("update accounts set active=false where email=$1",[email])
 try {
   await fail("","activation/recover",403,"POST",reset)
 } finally {
   await admin.query("update accounts set active=true where email=$1",[email])
 }
 const attempts=await Promise.all([1,2].map(()=>request("","activation/recover","POST",reset)))
 assert.deepEqual(attempts.map(x=>x.status).sort(),[201,403])
 await fail("","activation/recover",403,"POST",reset)
 await fail(back,"me",401)
 const log=(await ok(staff,path)).events
 assert.equal(log.filter((x:any)=>x.kind==="contract").length,2)
 assert.equal(JSON.stringify(log).includes(fresh.token),false)
 await t.test("RC · do contato à conciliação, exportação e suspensão da transportadora",()=>jornada({request,login,ok},admin,staff,leads.rows[0]))
 await t.test("Retenção LGPD — rascunho, aprovação, bloqueios e evidências", async () => {
  const boardBefore=await ok(staff,path), retention=boardBefore.retention
  assert.equal(retention.policies.filter((p:any)=>p.state==="aprovada").length,0)
  const draft=retention.policies.find((p:any)=>p.state==="rascunho")
  assert.ok(draft)
  assert.equal(draft.items.length,retention.definitions.length)
  const tickBefore=(await pool.query("select retention_tick() result")).rows[0].result
  await pool.query("select record_operation('worker',false)")
  const failedCycle=(await ok(staff,path)).operations
  assert.equal(failedCycle.failures,1)
  assert.equal(failedCycle.retention,"rascunho")
  await pool.query("select record_operation('worker',true)")
  const recoveredCycle=(await ok(staff,path)).operations
  assert.equal(recoveredCycle.failures,0)
  assert.equal(recoveredCycle.late,false)
  assert.deepEqual(tickBefore,{skipped:"sem_politica_aprovada"})
  await fail(staff,path,409,"POST",{kind:"retentionRun",policy:draft.id,mode:"execucao",mutationId:id()})
  await fail(staff,path,409,"POST",{kind:"retentionSaveDraft",policy:draft.id,notes:"Incompleto",items:[{dataClass:"leads",retentionDays:90}],mutationId:id()})
  const unchanged=(await ok(staff,path)).retention.policies.find((p:any)=>p.id===draft.id)
  assert.equal(unchanged.items.length,retention.definitions.length)
  const items=draft.items.map((i:any)=>({dataClass:i.data_class,retentionDays:i.retention_days,notes:i.notes}))
  await send({kind:"retentionSaveDraft",policy:draft.id,notes:"Revisão conferida para ensaio de retenção.",items})
  const tenantMember=(await admin.query("select m.id,m.tenant,m.branch,m.actor from memberships m where m.tenant=$1 and m.active order by m.role limit 1",[tenant])).rows[0]
  const seeded=(await admin.query("select m.id member,m.tenant,m.branch,m.actor,v.id vehicle,v.plate from memberships m join organizations o on o.id=m.tenant and o.segment='transportadora' join vehicles v on v.tenant=m.tenant and v.branch=m.branch and v.active where m.active and o.slug='rotaazul' limit 1")).rows[0]
  assert.ok(seeded)
  const ownerId=(await admin.query("select id from platform_users where email='owner@test.example'")).rows[0].id
  const oldLead="retencao-"+id(), recentLead="retencao-"+id()
  await admin.query("insert into demo_requests(fingerprint,contact,company,email,fleet,subject,consent_version,received_at) values($1,'Contato antigo','Empresa antiga','antigo@example.invalid','11–50','Demonstração','site-1',clock_timestamp()-interval '100 days'),($2,'Contato recente','Empresa recente','recente@example.invalid','11–50','Demonstração','site-1',clock_timestamp()-interval '10 days')",[oldLead,recentLead])
  const expiredPilot=id(), expiredOther=id(), liveSession=id()
  await admin.query("insert into sessions(token,member,expires_at,issued) values($1,$2,now()-interval '2 days',now()-interval '3 days'),($3,$4,now()-interval '2 days',now()-interval '3 days'),($5,$2,now()+interval '1 day',now())",[expiredPilot,tenantMember.id,expiredOther,seeded.member,liveSession])
  const oldPlatformSession="ret-ps-old-"+id(), livePlatformSession="ret-ps-live-"+id()
  await admin.query("insert into platform_sessions(owner_id,digest,expires_at) values($1,$2,now()-interval '1 day'),($1,$3,now()+interval '1 day')",[ownerId,oldPlatformSession,livePlatformSession])
  const oldLimit="ret-limit-old-"+id(), recentLimit="ret-limit-recent-"+id()
  await admin.query("insert into login_limits(key,started_at,hits) values($1,now()-interval '2 days',3),($2,now()-interval '1 hour',1)",[oldLimit,recentLimit])
  const oldInvite="ret-inv-old-"+id(), recentInvite="ret-inv-recent-"+id(), redeemedInvite="ret-inv-redeemed-"+id()
  await admin.query("insert into invitations(tenant,branch,email,role,token_hash,expires_at,redeemed_at) values($1,$2,'convite-antigo@example.invalid','gestor',$3,now()-interval '40 days',null),($1,$2,'convite-recente@example.invalid','gestor',$4,now()+interval '10 days',null),($1,$2,'convite-resgatado@example.invalid','gestor',$5,now()+interval '100 days',now()-interval '40 days')",[tenantMember.tenant,tenantMember.branch,oldInvite,recentInvite,redeemedInvite])
  const usedOldCode="ret-code-old-"+id(), usedRecentCode="ret-code-recent-"+id(), unusedCode="ret-code-unused-"+id()
  await admin.query("insert into platform_codes(owner_id,digest,used_at) values($1,$2,now()-interval '40 days'),($1,$3,now()-interval '10 days'),($1,$4,null)",[ownerId,usedOldCode,usedRecentCode,unusedCode])
  const keyAccountOld=id(), keyAccountRecent=id(), oldKeyDigest="ret-key-old-"+id(), recentKeyDigest="ret-key-recent-"+id()
  await admin.query("insert into accounts(id,email,name,password) values($1,$3,'Chave antiga','x'),($2,$4,'Chave recente','x')",[keyAccountOld,keyAccountRecent,"ret-key-old-"+id()+"@example.invalid","ret-key-recent-"+id()+"@example.invalid"])
  await admin.query("insert into recovery_keys(actor,digest,expires_at) values($1,$3,now()-interval '40 days'),($2,$4,now()-interval '10 days')",[keyAccountOld,keyAccountRecent,oldKeyDigest,recentKeyDigest])
  const alertOld="ret-alert-old-"+id(), alertRecent="ret-alert-recent-"+id(), alertOpen="ret-alert-open-"+id()
  await admin.query("insert into bi_inbox(tenant,branch,actor,code,resource,title,route,priority,created,resolved) values($1,$2,$3,$4,'retencao','Alerta antigo','/frota',1,now()-interval '500 days',now()-interval '400 days'),($1,$2,$3,$5,'retencao','Alerta recente','/frota',1,now()-interval '200 days',now()-interval '100 days'),($1,$2,$3,$6,'retencao','Alerta aberto','/frota',1,now()-interval '500 days',null)",[tenantMember.tenant,tenantMember.branch,tenantMember.actor,alertOld,alertRecent,alertOpen])
  const closedOrder=id(), oldAttachment=id()
  await admin.query("insert into orders(id,tenant,branch,number,plate,customer_name,driver,seller,fleet,occurrence,method,assignee_name,status,subtotal,discount,opened_at,completed_at,updated_at) values($1,$2,$3,(select coalesce(max(number),0)+1 from orders where tenant=$2 and branch=$3),'RET0A01','Cliente retenção','Motorista','Vendedor','Operação','Ensaio de retenção','Sistema','Operador','concluida',0,0,now()-interval '900 days',now()-interval '800 days',now()-interval '800 days')",[closedOrder,tenantMember.tenant,tenantMember.branch])
  await admin.query("insert into attachments(id,tenant,branch,order_id,actor,digest,bytes,at) values($1,$2,$3,$4,$5,$6,decode('ffd8ff','hex'),now()-interval '800 days')",[oldAttachment,tenantMember.tenant,tenantMember.branch,closedOrder,tenantMember.actor,id()])
  const driverId=id(), driverName="Motorista Retenção", photoShift=id(), driverShift=id(), checkTemplate=id(), checkSeries=id(), checkId=id()
  await admin.query("insert into fleet_drivers(id,tenant,branch,name,license,suffix,fingerprint,category,expires,availability,at) values($1,$2,$3,$4,decode('deadbeef','hex'),'4321',$5,'E',current_date+365,'inativo',now()-interval '200 days')",[driverId,seeded.tenant,seeded.branch,driverName,id()])
  await admin.query("insert into fleet_shifts(id,tenant,branch,driver,driver_name,vehicle,plate,at,ended) values($1,$2,$3,$4,$5,$6,$7,now()-interval '810 days',now()-interval '800 days'),($8,$2,$3,$4,$5,$6,$7,now()-interval '110 days',now()-interval '100 days')",[photoShift,seeded.tenant,seeded.branch,driverId,driverName,seeded.vehicle,seeded.plate,driverShift])
  await admin.query("insert into check_templates(id,tenant,branch,series,version,name,phase,questions) values($1,$2,$3,$4,1,'Retenção','pre','[]'::jsonb)",[checkTemplate,seeded.tenant,seeded.branch,checkSeries])
  await admin.query("insert into fleet_checks(id,tenant,branch,shift,series,template,operator,observed,answers,issue,severity,photo) values($1,$2,$3,$4,$5,$6,$7,now()-interval '800 days','[]'::jsonb,'Ensaio de retenção','critica',decode('ffd8ff','hex'))",[checkId,seeded.tenant,seeded.branch,photoShift,id(),checkTemplate,seeded.actor])
  const fuelId=id(), fuelReceipt="ret-"+id()
  await admin.query("insert into fuel_logs(id,tenant,branch,author,shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,photo,at) values($1,$2,$3,$4,$5,$6,$7,now()-interval '800 days',1000,20000,15000,'Posto retenção',$8,true,decode('ffd8ff','hex'),now()-interval '800 days')",[fuelId,seeded.tenant,seeded.branch,seeded.actor,photoShift,seeded.vehicle,seeded.plate,fuelReceipt])
  const oldAudit=id(), recentAudit=id()
  await admin.query("insert into audit(id,tenant,branch,actor,action,correlation,at) values($1,$2,$3,$4,'teste.retencao',$1,now()-interval '1900 days')",[oldAudit,tenantMember.tenant,tenantMember.branch,tenantMember.actor])
  await admin.query("insert into audit(id,tenant,branch,actor,action,correlation,at) values($1,$2,$3,$4,'teste.retencao',$1,now()-interval '10 days')",[recentAudit,tenantMember.tenant,tenantMember.branch,tenantMember.actor])
  const oldEvent=id(), recentEvent=id()
  await admin.query("insert into platform_events(id,owner_id,tenant,kind,detail,fingerprint,result,at) values($1,$2,null,'teste.retencao.antigo','{}'::jsonb,$3,'{}'::jsonb,now()-interval '1900 days'),($4,$2,null,'teste.retencao.recente','{}'::jsonb,$5,'{}'::jsonb,now()-interval '10 days')",[oldEvent,ownerId,"ev-old-"+id(),recentEvent,"ev-recent-"+id()])
  const oldReceipt=id()
  await admin.query("insert into receipts(tenant,branch,actor,id,digest,result,at) values($1,$2,$3,$4,$5,'{}'::jsonb,now()-interval '1900 days')",[tenantMember.tenant,tenantMember.branch,tenantMember.actor,oldReceipt,id()])
  const simulation=await send({kind:"retentionRun",policy:draft.id,mode:"simulacao"})
  assert.equal(simulation.state,"concluida")
  assert.equal(simulation.mode,"simulacao")
  assert.equal(simulation.items.length,retention.definitions.length)
  const simulatedLead=simulation.items.find((x:any)=>x.dataClass==="leads")
  assert.ok(simulatedLead.candidates>=1)
  assert.equal(simulatedLead.affected,0)
  assert.equal(simulatedLead.status,"simulada")
  assert.equal((await admin.query("select contact from demo_requests where fingerprint=$1",[oldLead])).rows[0].contact,"Contato antigo")
  assert.equal((await admin.query("select count(*)::int n from audit where id=$1",[oldAudit])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[expiredPilot])).rows[0].n,1)
  assert.equal((await admin.query("select octet_length(bytes) n from attachments where id=$1",[oldAttachment])).rows[0].n,3)
  assert.equal((await admin.query("select name from fleet_drivers where id=$1",[driverId])).rows[0].name,driverName)
  const simulatedFinance=simulation.items.find((x:any)=>x.dataClass==="financeiro")
  assert.equal(simulatedFinance.status,"revisao_pendente")
  assert.equal(simulatedFinance.affected,0)
  const holdLeads=await send({kind:"retentionHold",dataClass:"leads",reason:"Bloqueio global de leads no ensaio"})
  const holdSessions=await send({kind:"retentionHold",tenant,dataClass:"sessions",reason:"Bloqueio da empresa no ensaio"})
  assert.ok(holdLeads.id)
  assert.ok(holdSessions.id)
  const approved=await send({kind:"retentionApprove",policy:draft.id,reason:"Aprovada para ensaio de retenção"})
  assert.equal(approved.version,draft.version)
  await fail(staff,path,409,"POST",{kind:"retentionApprove",policy:draft.id,reason:"Tentativa de aprovar de novo",mutationId:id()})
  await fail(staff,path,409,"POST",{kind:"retentionSaveDraft",policy:draft.id,notes:"Tentativa após aprovação",items,mutationId:id()})
  const first=await send({kind:"retentionRun",policy:draft.id,mode:"execucao"})
  assert.equal(first.state,"concluida")
  assert.equal(first.items.length,retention.definitions.length)
  const leadRun=first.items.find((x:any)=>x.dataClass==="leads")
  assert.equal(leadRun.affected,0)
  assert.ok(leadRun.held>=1)
  assert.equal(leadRun.status,"aplicada")
  assert.equal((await admin.query("select contact from demo_requests where fingerprint=$1",[oldLead])).rows[0].contact,"Contato antigo")
  const sessionRun=first.items.find((x:any)=>x.dataClass==="sessions")
  assert.ok(sessionRun.affected>=1)
  assert.ok(sessionRun.held>=1)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[expiredPilot])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[expiredOther])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[liveSession])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from platform_sessions where digest=$1",[oldPlatformSession])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from platform_sessions where digest=$1",[livePlatformSession])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from login_limits where key=$1",[oldLimit])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from login_limits where key=$1",[recentLimit])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from invitations where token_hash=$1",[oldInvite])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from invitations where token_hash=$1",[redeemedInvite])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from invitations where token_hash=$1",[recentInvite])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from platform_codes where digest=$1",[usedOldCode])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from platform_codes where digest=$1",[usedRecentCode])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from platform_codes where digest=$1",[unusedCode])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from recovery_keys where actor=$1",[keyAccountOld])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from recovery_keys where actor=$1",[keyAccountRecent])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from bi_inbox where code=$1",[alertOld])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from bi_inbox where code=$1",[alertRecent])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from bi_inbox where code=$1",[alertOpen])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from audit where id=$1",[oldAudit])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from audit where id=$1",[recentAudit])).rows[0].n,1)
  assert.equal((await admin.query("select count(*)::int n from platform_events where id=$1",[oldEvent])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from platform_events where id=$1",[recentEvent])).rows[0].n,1)
  assert.deepEqual((await admin.query("select octet_length(bytes) n,redacted_at is not null redacted from attachments where id=$1",[oldAttachment])).rows[0],{n:0,redacted:true})
  assert.equal((await admin.query("select photo is null cleared from fleet_checks where id=$1",[checkId])).rows[0].cleared,true)
  assert.equal((await admin.query("select photo is null cleared from fuel_logs where id=$1",[fuelId])).rows[0].cleared,true)
  const anon=(await admin.query("select name,octet_length(license) license,suffix,fingerprint,category,expires=date '1970-01-01' expired,version from fleet_drivers where id=$1",[driverId])).rows[0]
  assert.deepEqual(anon,{name:"Motorista anonimizado",license:0,suffix:"",fingerprint:"anon:"+driverId,category:"",expired:true,version:2})
  const shiftNames=(await admin.query("select distinct driver_name from fleet_shifts where driver=$1",[driverId])).rows.map((r:any)=>r.driver_name)
  assert.deepEqual(shiftNames,["Motorista anonimizado"])
  const driverRun=first.items.find((x:any)=>x.dataClass==="fleet_drivers")
  assert.ok(driverRun.affected>=1)
  assert.ok(driverRun.detail.escalas_anonimizadas>=2)
  const fin=first.items.find((x:any)=>x.dataClass==="financeiro")
  assert.equal(fin.status,"revisao_pendente")
  assert.equal(fin.affected,0)
  assert.ok(fin.candidates>=1)
  assert.ok(fin.detail.recibos>=1)
  assert.equal((await admin.query("select count(*)::int n from receipts where id=$1",[oldReceipt])).rows[0].n,1)
  const runRow=(await admin.query("select mode,policy_version,policy_state,state,actor from retention_runs where id=$1",[first.run])).rows[0]
  assert.deepEqual(runRow,{mode:"execucao",policy_version:draft.version,policy_state:"aprovada",state:"concluida",actor:ownerId})
  assert.equal((await admin.query("select count(*)::int n from retention_run_items where run_id=$1",[first.run])).rows[0].n,retention.definitions.length)
  assert.equal(JSON.stringify((await admin.query("select detail from retention_run_items where run_id=$1",[first.run])).rows).includes("antigo@example.invalid"),false)
  const releasedLeads=await send({kind:"retentionRelease",id:holdLeads.id,reason:"Liberado após conferência do ensaio"})
  assert.equal(releasedLeads.id,holdLeads.id)
  const releasedSessions=await send({kind:"retentionRelease",id:holdSessions.id,reason:"Liberado após conferência do ensaio"})
  assert.equal(releasedSessions.id,holdSessions.id)
  await fail(staff,path,409,"POST",{kind:"retentionRelease",id:holdLeads.id,reason:"Tentativa de liberar novamente",mutationId:id()})
  const second=await send({kind:"retentionRun",policy:draft.id,mode:"execucao"})
  assert.equal(second.state,"concluida")
  const secondLeads=second.items.find((x:any)=>x.dataClass==="leads")
  assert.ok(secondLeads.affected>=1)
  assert.equal(secondLeads.held,0)
  const lead=(await admin.query("select contact,company,email,fingerprint,consent_version,received_at from demo_requests where fingerprint=$1",[oldLead])).rows[0]
  assert.equal(lead.contact,"")
  assert.equal(lead.company,"")
  assert.equal(lead.email,"")
  assert.equal(lead.fingerprint,oldLead)
  assert.equal(lead.consent_version,"site-1")
  assert.ok(lead.received_at)
  assert.equal((await admin.query("select contact from demo_requests where fingerprint=$1",[recentLead])).rows[0].contact,"Contato recente")
  const secondSessions=second.items.find((x:any)=>x.dataClass==="sessions")
  assert.ok(secondSessions.affected>=1)
  assert.equal(secondSessions.held,0)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[expiredPilot])).rows[0].n,0)
  assert.equal((await admin.query("select count(*)::int n from sessions where token=$1",[liveSession])).rows[0].n,1)
  assert.equal(second.items.find((x:any)=>x.dataClass==="fleet_drivers").candidates,0)
  assert.equal(second.items.find((x:any)=>x.dataClass==="fleet_drivers").affected,0)
  const after=await ok(staff,path)
  assert.ok(after.retention.runs.length>=3)
  assert.ok(after.retention.holds.some((h:any)=>h.id===holdLeads.id&&h.released_at&&h.release_reason))
  assert.ok(after.retention.holds.some((h:any)=>h.id===holdSessions.id&&h.released_at))
  const ap=after.retention.policies.find((p:any)=>p.id===draft.id)
  assert.equal(ap.state,"aprovada")
  assert.equal(ap.approved_email,"owner@test.example")
  assert.ok(ap.approved_at)
  assert.equal(ap.approval_reason,"Aprovada para ensaio de retenção")
  const tickAfter=(await pool.query("select retention_tick() result")).rows[0].result
  assert.deepEqual(tickAfter,{skipped:"ja_executado_nas_ultimas_23h"})
  assert.equal((await pool.query("select count(*)::int n from retention_runs")).rows[0].n,0)
  await assert.rejects(pool.query("update retention_policies set state='aprovada' where id=$1",[draft.id]),(e:any)=>e.code==="42501")
  await assert.rejects(pool.query("insert into retention_holds(tenant,data_class,reason,created_by) values(null,'leads','Tentativa direta de bloqueio',$1)",[ownerId]),(e:any)=>e.code==="42501")
  await assert.rejects(pool.query("delete from audit"),(e:any)=>e.code==="42501")
  await assert.rejects(pool.query("delete from platform_events"),(e:any)=>e.code==="42501")
  await assert.rejects(pool.query("select retention_run_internal($1,$2,$3)",["simulacao",draft.id,ownerId]),(e:any)=>e.code==="42501")
  const review=await send({kind:"retentionNewDraft",notes:"Nova revisão para ampliar prazo de leads."})
  assert.equal(review.version,2)
  await fail(staff,path,409,"POST",{kind:"retentionNewDraft",notes:"Rascunho duplicado",mutationId:id()})
  const reviewBoard=await ok(staff,path)
  const draft2=reviewBoard.retention.policies.find((p:any)=>p.id===review.id)
  assert.equal(draft2.state,"rascunho")
  assert.equal(draft2.items.length,reviewBoard.retention.definitions.length)
  assert.equal(draft2.items.find((i:any)=>i.data_class==="leads").retention_days,90)
  assert.equal(reviewBoard.retention.policies.find((p:any)=>p.id===draft.id).state,"aprovada")
  const items2=draft2.items.map((i:any)=>i.data_class==="leads"?{dataClass:i.data_class,retentionDays:180,notes:i.notes}:{dataClass:i.data_class,retentionDays:i.retention_days,notes:i.notes})
  await send({kind:"retentionSaveDraft",policy:review.id,notes:"Amplia prazo de leads para 180 dias.",items:items2})
  await send({kind:"retentionApprove",policy:review.id,reason:"Aprovada revisão para ampliar prazo de leads"})
  const final=await ok(staff,path)
  const finalDraft2=final.retention.policies.find((p:any)=>p.id===review.id)
  assert.equal(finalDraft2.state,"aprovada")
  assert.equal(finalDraft2.approved_email,"owner@test.example")
  assert.equal(finalDraft2.items.find((i:any)=>i.data_class==="leads").retention_days,180)
  assert.equal(final.retention.policies.find((p:any)=>p.id===draft.id).state,"substituida")
  await fail(staff,path,409,"POST",{kind:"retentionRun",policy:draft.id,mode:"execucao",mutationId:id()})
  const stats=(await admin.query("select kind,count(*)::int n from platform_events where kind like 'retention%' group by kind")).rows
  assert.deepEqual(Object.fromEntries(stats.map((r:any)=>[r.kind,r.n])),{retentionApprove:2,retentionHold:2,retentionNewDraft:1,retentionRelease:2,retentionRun:3,retentionSaveDraft:2})
 })
 await ok(staff,path+"/logout","POST",{})
 await fail(staff,path,401)
})

test("App: sessão separada, QR por empresa, rotação concorrente e revogação",async()=>{
 async function native(path:string, token?:string, body?:object){
 return fetch(url+path,{method:body?"POST":"GET",headers:{
 "x-syswork-request":"1","x-syswork-native":"1","content-type":"application/json",
 ...(token?{authorization:"Bearer "+token}:{})
 },body:body?JSON.stringify(body):undefined});
 }
 const r=await native("login",undefined,{email:"gestor@rotaazul.example",password:process.env.DEMO_PASSWORD});
 assert.ok(r.ok);
 assert.equal(r.headers.get("set-cookie"),null);
 const {accessToken}=await r.json();
 assert.match(accessToken,/^[0-9a-f]{64}$/);
 assert.equal((await request("sw_session="+accessToken,"me")).status,401);
 assert.equal((await native("me",manager.split("=")[1])).status,401);
 const me=await (await native("me",accessToken)).json();
 assert.equal(me.member,(await ok(manager,"me")).member);
 const foreign=(await ok(other,"frota/tires")).rows[0];
 assert.equal((await native("frota/tires/"+foreign.id,accessToken)).status,404);
 const local=(await ok(manager,"frota/tires")).rows[0];
 assert.equal((await native("frota/tires/"+local.id,accessToken)).status,200);
 const device=(await (await native("activation/devices",accessToken)).json()).find((d:any)=>d.current);
 const rotated=await Promise.all([1,2].map(()=>native("switch",accessToken,{member:me.member})));
 assert.deepEqual(rotated.map(x=>x.status).sort(),[201,401]);
 const next=(await rotated.find(x=>x.ok)!.json()).accessToken;
 assert.notEqual(next,accessToken);
 const renewed=(await (await native("activation/devices",next)).json()).find((d:any)=>d.current);
 assert.equal(renewed.id,device.id);
 assert.equal(renewed.issued,device.issued);
 assert.equal((await native("me",accessToken)).status,401);
 assert.ok((await native("me",next)).ok);
 assert.ok((await native("logout",next,{})).ok);
 assert.equal((await native("me",next)).status,401);
});
