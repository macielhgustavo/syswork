import { responses } from "../packages/contracts/responses";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { Client } from "pg";
import readBook from "read-excel-file/node";
import sharp from "sharp";
import { runOne, localExcel } from "../apps/worker/src/worker";
import { pool, setScope, transaction } from "../packages/db";
import type { Draft } from "../packages/contracts";
const url = process.env.API_URL!,
  admin = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
let A = "",
  B = "",
  T = "",
  a: any,
  b: any,
  resources: any,
  vehicle: string,
  tech: string,
  first: string,
  second: string;
const id = randomUUID;
async function request(
  cookie: string,
  path: string,
  method = "GET",
  body?: unknown,
  extra: Record<string, string> = {},
) {
  return fetch(url + path, {
    method,
    headers: {
      cookie,
      "x-syswork-request": "1",
      "content-type": "application/json",
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function ok(
  cookie: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  const r = await request(cookie, path, method, body);
  const v = await r.json();
  assert.ok(r.ok, path + " " + JSON.stringify(v));
  const target = method.toLowerCase() + " /" + path.split("?")[0];
  const contract = Object.entries(responses).find(([pattern]) =>
    new RegExp("^" + pattern.replace(/\{\w+\}/g, "[^/]+") + "$").test(target),
  );
  if (contract) contract[1].parse(v);
  return v;
}
async function login(email: string) {
  const r = await request("", "login", "POST", {
    email,
    password: process.env.DEMO_PASSWORD,
  });
  assert.equal(r.status, 201);
  const cookie = r.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  return cookie.split(";")[0];
}
const draft = (): Draft => ({
  vehicle,
  assignee: tech,
  km: 22500,
  fleet: "",
  driver: "=1+1",
  seller: "",
  occurrence: "Ensaio sintético",
  method: "Pix",
  discount: 1000,
  lines: [
    { service: first, quantity: 1000, expectedPrice: 15000 },
    { service: second, quantity: 2000, expectedPrice: 4500 },
  ],
});
const creation = (data = draft()) => ({
  baseVersion: 0,
  entityId: id(),
  mutationId: id(),
  data,
});
const make = async (data = draft()) => ok(A, "orders", "POST", creation(data));
async function close(order: string, baseVersion = 1) {
  for (const next of [
    "aberta",
    "atribuida",
    "execucao",
    "revisao",
    "concluida",
  ])
    await ok(A, "orders/" + order + "/transitions", "POST", {
      mutationId: id(),
      baseVersion: baseVersion++,
      next,
    });
  return baseVersion;
}
before(async () => {
  assert.match(
    new URL(process.env.DATABASE_URL!).pathname,
    /^\/sw_test_[a-f0-9]{32}$/,
  );
  await admin.connect();
  A = await login("admin@aurora.example");
  B = await login("admin@horizonte.example");
  T = await login("tecnico@aurora.example");
  a = await ok(A, "me");
  b = await ok(B, "me");
  resources = await ok(A, "resources");
  vehicle = resources.vehicles[0].id;
  tech = resources.members.find((x: any) => x.role === "tecnico").id;
  first = resources.services.find(
    (x: any) => x.name === "Alinhamento dianteiro",
  ).id;
  second = resources.services.find((x: any) => x.name === "Balanceamento").id;
});
after(async () => {
  await admin.end();
  await pool.end();
});
test("AC-01/02: API, banco, busca, arquivo e exportação isolam unidades e papéis", async () => {
  const own = await make(),
    foreign = (await ok(B, "orders")).rows[0];
  assert.equal((await request(B, "orders/" + own.id)).status, 404);
  const found = await ok(B, "orders?q=" + resources.vehicles[0].plate);
  assert.equal(found.rows.length, 0);
  assert.equal(
    (await request(A, "orders/" + foreign.id + "/documents/6")).status,
    404,
  );
  assert.equal(
    (await request(A, "orders/" + foreign.id + "/photos/" + id() + "/link"))
      .status,
    404,
  );
  const other = await ok(B, "resources");
  assert.equal(
    (
      await request(
        A,
        "orders",
        "POST",
        creation({ ...draft(), vehicle: other.vehicles[0].id }),
      )
    ).status,
    422,
  );
  assert.equal(
    (await request(T, "registry/services/" + first, "PATCH", { price: 1 }))
      .status,
    403,
  );
  assert.equal(
    (
      await request(T, "orders/" + own.id + "/payments", "POST", {
        mutationId: id(),
        amount: 1,
        method: "Pix",
      })
    ).status,
    403,
  );
  assert.equal((await request(T, "exports/orders.xlsx")).status, 403);
  const wb = await readBook(
    Buffer.from(await (await request(B, "exports/orders.xlsx")).arrayBuffer()),
  );
  assert.ok(!JSON.stringify(wb).includes(own.id));
  await transaction(async (db) => {
    assert.equal(
      (await db.query("select count(*)::int n from orders")).rows[0].n,
      0,
    );
    await setScope(db, a);
    assert.equal(
      (await db.query("select id from orders where id=$1", [foreign.id]))
        .rowCount,
      0,
    );
  });
  const unassigned = await make({ ...draft(), assignee: a.actor });
  assert.equal((await request(T, "orders/" + unassigned.id)).status, 404);
});
test("AC-03/04/16: snapshots preservam preço, PDF e XLSX tipados e conferidos", async () => {
  const o = await make();
  assert.equal(o.total, 23000);
  await ok(A, "registry/services/" + first, "PATCH", { price: 17777 });
  try {
    assert.equal((await request(A, "orders", "POST", creation())).status, 409);
    const version = await close(o.id);
    const d = await ok(A, "orders/" + o.id);
    assert.deepEqual([d.subtotal, d.discount, d.total], [24000, 1000, 23000]);
    assert.equal(d.items.find((i: any) => i.service === first).price, 15000);
    const pdf = await request(A, "orders/" + o.id + "/documents/" + version);
    assert.equal(pdf.status, 200);
    const pdfText = execFileSync("pdftotext", ["-", "-"], {
      input: Buffer.from(await pdf.arrayBuffer()),
      encoding: "utf8",
    });
    assert.match(pdfText, /230,00/);
    assert.match(pdfText, new RegExp("Versão " + version));
    const wb = await readBook(
      Buffer.from(
        await (
          await request(A, "exports/orders.xlsx?q=" + d.plate)
        ).arrayBuffer(),
      ),
    );
    const row = wb
      .find((s) => s.sheet === "OS")!
      .data.find((r) => r[0] === o.id)!;
    assert.equal(row[15], 230);
    assert.equal(row[5], "=1+1");
    assert.ok(row[2] instanceof Date);
    assert.ok(wb.find((s) => s.sheet === "Itens")!.data.length > 1);
    assert.equal(
      (await request(A, "orders/" + o.id + "/documents/1")).status,
      404,
    );
  } finally {
    await ok(A, "registry/services/" + first, "PATCH", { price: 15000 });
  }
});
test("AC-05/06/08/11: entradas inválidas, fechamento e edições concorrentes", async () => {
  for (const data of [
    { ...draft(), discount: -1 },
    { ...draft(), total: 1 },
    {
      ...draft(),
      lines: [{ service: first, expectedPrice: 15000, quantity: 0 }],
    },
  ])
    assert.equal(
      (await request(A, "orders", "POST", { ...creation(), data })).status,
      422,
    );
  const o = await make({ ...draft(), vehicle: null });
  const route = "orders/" + o.id + "/transitions";
  assert.equal(
    (
      await request(A, route, "POST", {
        mutationId: id(),
        next: "aberta",
        baseVersion: 1,
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await request(A, route, "POST", {
        mutationId: id(),
        next: "concluida",
        baseVersion: 1,
      })
    ).status,
    422,
  );
  const edits = await Promise.all(
    [1, 2].map((k) =>
      request(A, "orders/" + o.id, "PATCH", {
        mutationId: id(),
        baseVersion: 1,
        entityId: o.id,
        data: { ...draft(), km: k },
      }),
    ),
  );
  assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409]);
  const version = await close(o.id, 2);
  assert.equal(
    (
      await request(A, "orders/" + o.id, "PATCH", {
        mutationId: id(),
        baseVersion: version,
        entityId: o.id,
        data: draft(),
      })
    ).status,
    422,
  );
  assert.equal((await ok(A, "orders/" + o.id)).events.length, 7);
});
test("AC-07/10: numeração sob concorrência, replay e perda de resposta", async () => {
  const v = creation();
  const created = await Promise.all(
    Array.from({ length: 6 }, () => ok(A, "orders", "POST", v)),
  );
  assert.equal(new Set(created.map((x) => x.id)).size, 1);
  assert.equal((await ok(A, "orders/" + v.entityId)).events.length, 1);
  assert.equal(
    (await request(A, "orders", "POST", { ...v, data: { ...v.data, km: 5 } }))
      .status,
    409,
  );
  const independent = await Promise.all(
    Array.from({ length: 12 }, () => make()),
  );
  assert.equal(new Set(independent.map((x) => x.number)).size, 12);
});
test("AC-12/18: foto privada idempotente, URL expirada, revogação e contexto", async () => {
  const o = await make(),
    v = {
      id: id(),
      data: (
        await sharp({
          create: { width: 8, height: 8, channels: 3, background: "#505888" },
        })
          .png()
          .toBuffer()
      ).toString("base64"),
    };
  const base = "orders/" + o.id + "/photos";
  await ok(A, base, "POST", v);
  await ok(A, base, "POST", v);
  assert.equal((await ok(A, "orders/" + o.id)).attachments.length, 1);
  const { url: link } = await ok(A, base + "/" + v.id + "/link");
  const relative = link.replace("/api/v1/", "");
  assert.equal(
    (await request(A, relative)).headers.get("content-type"),
    "image/jpeg",
  );
  assert.equal((await request(B, relative)).status, 404);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal((await request(A, relative)).status, 403);
  assert.equal(
    (
      await request(A, "orders", "POST", creation(), {
        "x-syswork-member": b.member,
      })
    ).status,
    403,
  );
  const e = "invite-" + id() + "@example.invalid",
    expiredInvite = await ok(A, "invitations", "POST", {
      email: e,
      role: "tecnico",
    });
  await admin.query(
    "update invitations set expires_at=now()-interval '1 minute' where email=$1",
    [e],
  );
  assert.equal(
    (
      await request("", "invitations/accept", "POST", {
        ...expiredInvite,
        name: "Teste",
        password: process.env.DEMO_PASSWORD,
      })
    ).status,
    403,
  );
  const inv = await ok(A, "invitations", "POST", { email: e, role: "tecnico" });
  await ok("", "invitations/accept", "POST", {
    ...inv,
    name: "Teste",
    password: process.env.DEMO_PASSWORD,
  });
  const session = await login(e);
  const identity = await ok(session, "me");
  await ok(A, "members/" + identity.member + "/revoke", "POST", {});
  assert.equal((await request(session, "me")).status, 401);
  assert.equal(
    (await request(session, "orders", "POST", creation())).status,
    401,
  );
  assert.equal(
    (
      await request(
        A,
        "registry/customers",
        "POST",
        { name: "Exemplo" },
        { origin: "https://example.invalid" },
      )
    ).status,
    403,
  );
});
test("AC-17: cancelamento, recebimentos concorrentes e estorno compensatório", async () => {
  const before = (await ok(A, "dashboard")).metrics;
  const o = await make(),
    cancel = await make();
  await ok(A, "orders/" + cancel.id + "/transitions", "POST", {
    mutationId: id(),
    next: "cancelada",
    reason: "Teste",
    baseVersion: 1,
  });
  await close(o.id);
  const path = "orders/" + o.id + "/payments";
  const hits = await Promise.all(
    [1, 2].map(() =>
      request(A, path, "POST", {
        mutationId: id(),
        amount: 23000,
        method: "Pix",
      }),
    ),
  );
  assert.deepEqual(hits.map((r) => r.status).sort(), [201, 422]);
  const pay = await hits.find((r) => r.ok)!.json();
  const middle = (await ok(A, "dashboard")).metrics;
  assert.equal(middle.billed - before.billed, 23000);
  assert.equal(middle.received - before.received, 23000);
  const rev = { mutationId: id(), reason: "Teste" };
  await ok(A, path + "/" + pay.id + "/reverse", "POST", rev);
  await ok(A, path + "/" + pay.id + "/reverse", "POST", rev);
  const end = (await ok(A, "dashboard")).metrics;
  assert.equal(end.received, before.received);
  assert.equal(end.outstanding - before.outstanding, 23000);
});
test("AC-14/28: resposta ambígua e queda depois do efeito externo", async () => {
  await admin.query("update outbox set status='sincronizado' where tenant=$1", [
    a.tenant,
  ]);
  const o = await make();
  await close(o.id);
  const ambiguous = {
    async deliver(unit: any, job: any) {
      await localExcel.deliver(unit, job);
      throw Error("timeout sintético após efeito");
    },
  };
  await runOne(a, ambiguous);
  const effect = async () =>
    (
      await admin.query(
        "select version,document from excel_mock where external_id=$1",
        [o.id],
      )
    ).rows;
  assert.equal((await effect()).length, 1);
  await admin.query(
    "update outbox set status='processando',available_at=now()-interval '1 second' where order_id=$1",
    [o.id],
  );
  const crash = spawnSync(
    process.execPath,
    ["--import", "tsx", "tests/worker-interruption.ts", a.tenant, a.branch],
    { env: process.env },
  );
  assert.equal(crash.status, 73);
  await admin.query(
    "update outbox set available_at=now()-interval '1 second' where order_id=$1",
    [o.id],
  );
  await runOne(a);
  assert.equal((await effect()).length, 1);
  assert.equal((await effect())[0].document.items.length, 2);
  assert.equal(
    (await admin.query("select status from outbox where order_id=$1", [o.id]))
      .rows[0].status,
    "sincronizado",
  );
});
test("importação com mapeamento, prévia, erros por linha e replay", async () => {
  const v = {
    format: "csv",
    delimiter: ";",
    data: Buffer.from("Nome;Valor\nTeste de importação;12,50").toString(
      "base64",
    ),
    mapping: { name: "Nome", price: "Valor" },
    confirm: false,
    mutationId: id(),
  };
  const p = await ok(A, "imports/services", "POST", v);
  assert.equal(p.preview[0].record.price, 1250);
  assert.equal(
    (await ok(A, "resources")).services.some(
      (x: any) => x.name === "Teste de importação",
    ),
    false,
  );
  await ok(A, "imports/services", "POST", { ...v, confirm: true });
  await ok(A, "imports/services", "POST", { ...v, confirm: true });
  assert.match(
    (await ok(A, "imports/services", "POST", v)).preview[0].error,
    /Duplicado/,
  );
});
test("AC-06: política, execução atribuída, comprovante e fechamento auditado", async () => {
  const old = await ok(A, "settings");
  const o = await make({ ...draft(), km: null, method: "" });
  try {
    await ok(A, "settings", "PATCH", {
      ...old,
      require_km: true,
      require_photo: true,
      require_method: true,
    });
    for (const [i, next] of [
      "aberta",
      "atribuida",
      "execucao",
      "revisao",
    ].entries())
      await ok(A, "orders/" + o.id + "/transitions", "POST", {
        baseVersion: i + 1,
        mutationId: id(),
        next,
      });
    const finish = (version: number) =>
      request(A, "orders/" + o.id + "/transitions", "POST", {
        baseVersion: version,
        mutationId: id(),
        next: "concluida",
      });
    assert.equal((await finish(5)).status, 422);
    assert.equal(
      (
        await request(T, "orders/" + o.id + "/execution", "PATCH", {
          baseVersion: 5,
          mutationId: id(),
          km: 45000,
          occurrence: "Teste",
          method: "Pix",
        })
      ).status,
      403,
    );
    await ok(T, "orders/" + o.id + "/execution", "PATCH", {
      baseVersion: 5,
      mutationId: id(),
      km: 45000,
      occurrence: "Teste",
    });
    assert.equal((await finish(6)).status, 422);
    await ok(A, "orders/" + o.id + "/execution", "PATCH", {
      baseVersion: 6,
      mutationId: id(),
      km: 45000,
      occurrence: "Teste",
      method: "Pix",
    });
    assert.equal((await finish(7)).status, 422);
    const photo = await sharp({
      create: { width: 6, height: 6, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    await ok(T, "orders/" + o.id + "/photos", "POST", {
      id: id(),
      data: photo.toString("base64"),
    });
    assert.equal((await finish(7)).status, 201);
    await ok(A, "settings", "PATCH", { ...old, discount_bps: 1 });
    assert.equal((await request(A, "orders", "POST", creation())).status, 422);
  } finally {
    await ok(A, "settings", "PATCH", old);
  }
});
test("contatos, frotas, histórico de preço, importação XLSX e relatório filtrado", async () => {
  const cust = await ok(A, "registry/customers", "POST", {
    name: "Frota sintética " + id(),
  });
  const contact = await ok(A, "customers/" + cust.id + "/contacts", "POST", {
    name: "Contato piloto",
    contact: "piloto@example.invalid",
  });
  const fleet = await ok(A, "customers/" + cust.id + "/fleets", "POST", {
    name: "Regional",
  });
  assert.equal(
    (await ok(A, "customers/" + cust.id + "/related")).contacts[0].id,
    contact.id,
  );
  await ok(A, "customers/" + cust.id + "/contacts/" + contact.id, "PATCH", {
    active: false,
  });
  assert.equal(
    (await request(B, "customers/" + cust.id + "/related")).status,
    404,
  );
  const car = await ok(A, "registry/vehicles", "POST", {
    plate: "ZZZ9X99",
    customer: cust.id,
    fleetId: fleet.id,
  });
  const o = await make({ ...draft(), vehicle: car.id });
  assert.equal((await ok(A, "orders/" + o.id)).fleet, "Regional");
  await close(o.id);
  const report = await ok(A, "reports?q=ZZZ9X99");
  assert.equal(report.summary.completed, 1);
  assert.equal(report.summary.billed, 23000);
  assert.equal(report.services.length, 2);
  const prices = await ok(A, "services/" + first + "/prices");
  assert.equal(prices[0].price, 15000);
  assert.ok(prices.some((p: any) => p.previous === 17777));
  const { default: write } = await import("write-excel-file/node");
  const data = (
    await write([
      ["name", "price"],
      ["Serviço XLSX", "31,25"],
    ]).toBuffer()
  ).toString("base64");
  const input = {
    data,
    format: "xlsx",
    mapping: {},
    confirm: false,
    mutationId: id(),
  };
  const pre = await ok(A, "imports/services", "POST", input);
  assert.equal(pre.preview[0].record.price, 3125);
  await ok(A, "imports/services", "POST", { ...input, confirm: true });
});
test("AC-01/18: organização e filial por configuração, troca rotaciona sessão e sela unidade", async () => {
  const source = await login("admin@aurora.example");
  const other = await ok(source, "organizations", "POST", {
    name: "Organização sintética",
    slug: "teste-" + id(),
    unit: "Primeira",
    timezone: "America/Manaus",
  });
  const switchTo = async (cookie: string, member: string) => {
    const res = await request(cookie, "switch", "POST", { member });
    assert.equal(res.status, 201);
    return res.headers.get("set-cookie")!.split(";")[0];
  };
  const target = await switchTo(source, other.member);
  assert.equal((await request(source, "me")).status, 401);
  assert.equal((await ok(target, "resources")).vehicles.length, 0);
  assert.equal((await ok(target, "me")).timezone, "America/Manaus");
  const sub = await ok(target, "branches", "POST", { name: "Segunda" });
  const third = await switchTo(target, sub.member);
  assert.equal((await ok(third, "me")).unit, "Segunda");
  assert.equal(
    (await request(T, "switch", "POST", { member: sub.member })).status,
    403,
  );
});
test("mapeamento Excel por unidade e reconciliação de versão e conteúdo", async () => {
  const current = await ok(A, "integrations/excel/mapping");
  await ok(A, "integrations/excel/mapping", "PATCH", {
    ...current,
    orders: { ...current.orders, numero_os: "Número OS" },
  });
  try {
    await admin.query(
      "update outbox set status='sincronizado' where tenant=$1",
      [a.tenant],
    );
    const o = await make();
    await close(o.id);
    await runOne(a);
    const projection = (
      await admin.query(
        "select document from excel_mock where external_id=$1",
        [o.id],
      )
    ).rows[0].document;
    assert.equal(projection.order["Número OS"], o.number);
    assert.equal(projection.items[0].external_id, o.id);
    assert.equal(
      (await ok(A, "integrations/excel/reconciliation")).find(
        (r: any) => r.number === o.number,
      ).result,
      "conciliado",
    );
    await admin.query(
      "update excel_mock set document='{}' where external_id=$1",
      [o.id],
    );
    assert.equal(
      (await ok(A, "integrations/excel/reconciliation")).find(
        (r: any) => r.number === o.number,
      ).result,
      "conteúdo divergente",
    );
    assert.equal(
      (await ok(B, "integrations/excel/mapping")).orders.numero_os,
      "numero_os",
    );
  } finally {
    await ok(A, "integrations/excel/mapping", "PATCH", current);
  }
});
test("reabertura exige política, motivo e estorno; revisão anterior continua legível", async () => {
  const old = await ok(A, "settings");
  const o = await make({
    ...draft(),
    openedAt: new Date(Date.now() - 3600000).toISOString(),
  });
  const original = await close(o.id);
  const reopen = () =>
    request(A, "orders/" + o.id + "/reopen", "POST", {
      mutationId: id(),
      baseVersion: original,
      reason: "Revisão autorizada sintética",
    });
  assert.equal((await reopen()).status, 422);
  try {
    await ok(A, "settings", "PATCH", { ...old, allow_reopen: true });
    const p = await ok(A, "orders/" + o.id + "/payments", "POST", {
      mutationId: id(),
      amount: 23000,
      method: "Pix",
    });
    assert.equal((await reopen()).status, 422);
    await ok(A, "orders/" + o.id + "/payments/" + p.id + "/reverse", "POST", {
      mutationId: id(),
      reason: "Correção",
    });
    assert.equal((await reopen()).status, 201);
    await ok(A, "orders/" + o.id, "PATCH", {
      entityId: o.id,
      mutationId: id(),
      baseVersion: original + 1,
      data: { ...draft(), discount: 2000 },
    });
    const revised = await close(o.id, original + 2);
    for (const [version, total] of [
      [original, "230,00"],
      [revised, "220,00"],
    ]) {
      const doc = await request(A, "orders/" + o.id + "/documents/" + version);
      assert.equal(doc.status, 200);
      const text = execFileSync("pdftotext", ["-", "-"], {
        input: Buffer.from(await doc.arrayBuffer()),
        encoding: "utf8",
      });
      assert.ok(text.includes(String(total)));
    }
  } finally {
    await ok(A, "settings", "PATCH", old);
  }
});
test("avisos refletem estado e atribuição sem duplicar a ordem", async () => {
  const o = await make();
  await ok(A, "orders/" + o.id + "/transitions", "POST", {
    baseVersion: 1,
    mutationId: id(),
    next: "aberta",
  });
  assert.equal(
    (await ok(A, "alerts")).filter((r: any) => r.id === o.id).length,
    1,
  );
  assert.equal(
    (await ok(T, "alerts")).filter((r: any) => r.id === o.id).length,
    0,
  );
  await ok(A, "orders/" + o.id + "/transitions", "POST", {
    baseVersion: 2,
    mutationId: id(),
    next: "atribuida",
  });
  assert.equal(
    (await ok(T, "alerts")).filter((r: any) => r.id === o.id).length,
    1,
  );
  assert.equal(
    (await ok(B, "alerts")).filter((r: any) => r.id === o.id).length,
    0,
  );
});
