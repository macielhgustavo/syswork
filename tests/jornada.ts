import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID as id } from "node:crypto";
import type { Client } from "pg";
import readBook from "read-excel-file/node";

type Api = {
  request: (
    cookie: string,
    path: string,
    method?: string,
    body?: unknown,
  ) => Promise<Response>;
  login: (email: string) => Promise<string>;
  ok: (
    cookie: string,
    path: string,
    method?: string,
    body?: unknown,
  ) => Promise<any>;
};

// Reutiliza o contato e a sessão interna da suíte. A operação de cliente usa
// apenas HTTP. A conexão administrativa serve para ler o resultado persistido.
export async function jornada(
  { request, login, ok }: Api,
  db: Client,
  staff: string,
  lead: { email: string; company: string },
) {
  const mutate = (cookie: string, path: string, data: object) =>
    ok(cookie, path, "POST", { mutationId: id(), ...data });
  const control = (data: object) => mutate(staff, "platform", data);
  const plan = (
    await control({
      kind: "plan",
      name: "Piloto RC",
      capacity: 50,
      days: 60,
      monthly: null,
      intelligence: true,
    })
  ).id;
  const { tenant, branch, token } = await control({
    kind: "create",
    slug: "jornada-rc",
    name: lead.company,
    unit: "Matriz RC",
    email: lead.email,
    plan,
  });
  const accept = async (email: string, token: string, name: string) => {
    const r = await request("", "invitations/accept", "POST", {
      tenant,
      branch,
      token,
      name,
      password: process.env.DEMO_PASSWORD,
    });
    assert.equal(r.status, 201, "Aceite de " + name);
    return login(email);
  };
  const owner = await accept(lead.email, token, "Responsável RC");
  const invite = async (role: string) => {
    const email = role + "@jornada.example";
    const invitation = await ok(owner, "invitations", "POST", { email, role });
    return accept(email, invitation.token, role);
  };
  const finance = await invite("financeiro"),
    driver = await invite("motorista");
  const setup = (data: object) => mutate(owner, "activation", data);
  await setup({ kind: "threshold", depth: 60 });
  await setup({
    kind: "vehicles",
    rows: [
      {
        mutationId: id(),
        plate: "RCJ1A01",
        kind: "cavalo",
        axleLayout: "cavalo_6x2",
        odometerKm: 10000,
      },
    ],
  });
  const vehicle = (await ok(owner, "frota/vehicles")).rows[0].id;
  const catalog = await ok(owner, "frota/catalog");
  const batch = {
    mutationId: id(),
    kind: "tires",
    rows: ["RC-01", "RC-02"].map((fireNumber) => ({
      mutationId: id(),
      fireNumber,
      model: catalog.models[0].id,
      size: catalog.sizes[0].id,
      costCents: 12345,
    })),
  };
  await setup(batch);
  await setup(batch);
  const { contract, overview } = await ok(owner, "activation");
  assert.deepEqual(
    [
      contract.status,
      contract.capacity,
      contract.used,
      Number(overview.tires),
      overview.depth,
    ],
    ["avaliacao", 50, 1, 2, 60],
  );
  const tires = (await ok(owner, "frota/tires")).rows;
  const mount = async (i: number, position: string) => {
    const tire = tires[i];
    const { version } = await mutate(
      owner,
      "frota/tires/" + tire.id + "/movements",
      {
        type: "montagem",
        baseVersion: tire.version,
        vehicle,
        position,
        odometerKm: 10000,
      },
    );
    return { id: tire.id, baseVersion: version, position };
  };
  const first = await mount(0, "1E"),
    second = await mount(1, "1D");
  const path = "frota/tires/" + first.id;
  const reading = {
    mutationId: id(),
    grooveExt: 85,
    grooveCenter: 55,
    grooveInt: 78,
    pressurePsi: 98,
  };
  assert.equal(
    (await mutate(owner, path + "/inspections", reading)).level,
    "atencao",
  );
  await mutate(owner, path + "/inspections", reading);
  await mutate(owner, "frota/vehicles/" + vehicle + "/odometer", { km: 11000 });
  await mutate(owner, "frota/vehicles/" + vehicle + "/tire-swaps", {
    first,
    second,
    odometerKm: 11000,
  });
  const detail = await ok(owner, path);
  assert.deepEqual(
    [detail.tire.position, detail.tire.km, detail.inspections.length],
    ["1D", 1000, 1],
  );
  const pending = detail.movements.find(
    (m: any) => m.cost_state === "pendente",
  );
  const decision = "frota/costs/" + pending.id + "/decision";
  const review = {
    mutationId: id(),
    decision: "aprovado",
    note: "Nota sintética conferida",
  };
  assert.equal((await request(owner, decision, "POST", review)).status, 403);
  assert.equal(
    (
      await db.query("select id from tire_cost_decisions where movement=$1", [
        pending.id,
      ])
    ).rowCount,
    0,
  );
  await mutate(finance, decision, review);
  await mutate(finance, decision, review);
  assert.equal((await ok(owner, path)).tire.cost, 12345);

  const ops = (data: object) => mutate(owner, "frota/operations", data);
  const person = await ops({
    kind: "driver",
    operator: (await ok(driver, "me")).actor,
    license: "00123456789",
    category: "E",
    name: "Condutor RC",
    expires: "2099-05-01",
    availability: "disponivel",
  });
  const shift = await ops({ kind: "assign", driver: person.id, vehicle });
  const fuel = await mutate(driver, "frota/supplies", {
    kind: "fuel",
    target: vehicle,
    shift: shift.id,
    observedAt: new Date().toISOString(),
    km: 11000,
    cents: 50000,
    ml: 100000,
    receipt: "RC-01",
    supplier: "Posto RC",
    full: true,
  });
  for (const [cookie, state] of [
    [owner, "aprovado"],
    [finance, "conciliado"],
  ])
    await mutate(cookie, "frota/supplies", {
      kind: "reviewFuel",
      id: fuel.id,
      state,
    });
  await ops({ kind: "release", id: shift.id });
  await mutate(owner, path + "/inspections", {
    ...reading,
    mutationId: id(),
    grooveCenter: 14,
  });
  const today = new Date().toISOString().slice(0, 10);
  await ops({
    kind: "repair",
    vehicle,
    title: "Substituir pneu RC-01",
    severity: "critica",
    scheduled: today,
  });
  await mutate(owner, "frota/signals", { action: "evaluate" });
  const notices = (await ok(owner, "frota/signals")).rows;
  for (const code of ["groove", "service"])
    assert.ok(
      notices.some((n: any) => n.code === code),
      code,
    );

  const removed = await mutate(owner, path + "/movements", {
    type: "retirada",
    baseVersion: detail.tire.version,
    odometerKm: 11000,
  });
  await mutate(owner, path + "/movements", {
    type: "descarte",
    baseVersion: removed.version,
    reason: "Sulco crítico",
  });
  const report = "frota/intelligence";
  const query =
    "?report=cpk&group=fire&from=" +
    new Date(Date.now() - 86400000).toISOString().slice(0, 10) +
    "&to=" +
    today;
  const bi = await ok(owner, report + query);
  assert.equal(bi.total, 1);
  assert.deepEqual(bi.rows[0].slice(0, 8), [
    "RC-01",
    1,
    1,
    1000,
    1000,
    123.45,
    123.45,
    0.12345,
  ]);
  for (const format of ["pdf", "xlsx"]) {
    const endpoint = report + "/" + format + query;
    assert.equal((await request(driver, endpoint)).status, 403);
    const response = await request(owner, endpoint);
    assert.equal(response.status, 200);
    const input = Buffer.from(await response.arrayBuffer());
    if (format === "pdf") {
      const text = execFileSync("pdftotext", ["-", "-"], {
        input,
        encoding: "utf8",
      });
      assert.match(text, /RC-01/);
      assert.match(text, /0,12345/);
    } else {
      const book = await readBook(input);
      assert.deepEqual(book.find((s) => s.sheet === "Indicadores")?.data, [
        bi.columns,
        ...bi.rows,
      ]);
      assert.equal(
        book.find((s) => s.sheet === "Critérios")?.data[1][1],
        bi.scope,
      );
    }
  }
  const change = {
    kind: "contract",
    tenant,
    plan,
    reason: "Ensaio de interrupção RC",
  };
  await control({ ...change, revision: 1, status: "suspensa" });
  for (const cookie of [owner, finance, driver])
    assert.equal((await request(cookie, "me")).status, 401);
  assert.equal(
    (
      await request(owner, path + "/inspections", "POST", {
        ...reading,
        mutationId: id(),
      })
    ).status,
    401,
  );
  const persisted = await db.query(
    `select
 (select count(*)::int from tire_inspections where tire=$1) inspections,
 (select count(*)::int from tire_cost_decisions where movement=$2) decisions,
 (select count(*)::int from sessions s join memberships m on m.id=s.member where m.tenant=$3) sessions,
 (select state from fuel_logs where id=$4) fuel`,
    [first.id, pending.id, tenant, fuel.id],
  );
  assert.deepEqual(persisted.rows[0], {
    inspections: 2,
    decisions: 1,
    sessions: 0,
    fuel: "conciliado",
  });
  await control({ ...change, revision: 2, status: "ativa" });
  assert.equal((await request(owner, report + query)).status, 401);
  const resumed = await login(lead.email);
  assert.deepEqual((await ok(resumed, report + query)).rows, bi.rows);
}
