import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createOutbox } from "../apps/mobile/src/outbox";
import { validGrant } from "../apps/mobile/src/session";
const target = randomUUID();
const km = { target, kind: "km" as const, km: 100, label: "KM" };
const ack = async () => ({ id: target, state: "registrada" });
function fixture() {
  const data = new Map<string, string>();
  const store = {
    async getItem(k: string) {
      return data.get(k) ?? null;
    },
    async setItem(k: string, v: string) {
      data.set(k, v);
    },
  };
  return {
    data,
    store,
    make: (send: Parameters<typeof createOutbox>[2] = ack) =>
      createOutbox(store, randomUUID, send),
  };
}
test("fila: 60 coletas concorrentes, reinício, descarte e isolamento", async () => {
  const { make } = fixture(),
    q = make();
  await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      q.enqueue(i % 2 ? "b" : "a", { ...km, km: i }),
    ),
  );
  const rows = await make().loadQueue("a");
  assert.equal(new Set(rows.map((i) => i.mutationId)).size, 30);
  assert.ok(rows.every((i) => i.km! % 2 === 0));
  await Promise.all([
    q.removeFromQueue("a", rows[0].mutationId),
    q.enqueue("a", km),
  ]);
  assert.equal((await q.loadQueue("a")).length, 30);
  assert.equal((await q.flushQueue("a")).sent, 30);
  assert.equal((await q.loadQueue("b")).length, 30);
});
test("fila: envios simultâneos compartilham voo e preservam inclusão durante POST", async () => {
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const start = new Promise<void>((r) => (started = r));
  const ids: unknown[] = [];
  const q = fixture().make(async (m, body) => {
    assert.equal(m, "a");
    ids.push(body.mutationId);
    started();
    await gate;
    return ack();
  });
  const [first] = await q.enqueue("a", km);
  const flush = q.flushQueue("a");
  await start;
  await assert.rejects(q.removeFromQueue("a", first.mutationId));
  await q.enqueue("a", km);
  assert.equal(flush, q.flushQueue("a"));
  release();
  assert.equal((await flush).sent, 2);
  assert.equal(new Set(ids).size, 2);
  assert.equal((await q.loadQueue("a")).length, 0);
});
test("fila: resposta perdida preserva versão, horário e UUID no replay, conflito confirmado sai", async () => {
  const { make } = fixture();
  const calls: unknown[] = [];
  const q = make(async (_, body) => {
    calls.push(body);
    throw Error("offline");
  });
  await q.enqueue("a", {
    kind: "afericao",
    target,
    label: "A",
    baseVersion: 4,
    grooveCenter: 10,
    grooveExt: 12,
    grooveInt: 13,
    pressurePsi: 90,
  });
  assert.equal((await q.flushQueue("a")).remaining[0].attempts, 1);
  const next = make(async (_, body) => {
    assert.deepEqual(body, calls[0]);
    return { state: "conflito", id: randomUUID() };
  });
  assert.deepEqual(await next.flushQueue("a"), {
    sent: 0,
    conflicts: 1,
    remaining: [],
  });
});
test("fila: restaura réplica e bloqueia sobrescrita de dados ilegíveis", async () => {
  const { make, data } = fixture();
  const initial = await make().enqueue("a", km);
  const k = "syswork.queue.a.0";
  data.set(k, "{");
  assert.deepEqual(await make().loadQueue("a"), initial);
  data.set(k + ".copy", "null");
  await assert.rejects(make().enqueue("a", km));
  assert.equal(data.get(k), "{");
});
test("fila: falha no commit local após recibo permite replay idempotente", async () => {
  const { make, store } = fixture();
  const rows = await make().enqueue("a", km);
  const set = store.setItem;
  store.setItem = async (k, v) => {
    if (k === "syswork.queue.a") throw Error("quota");
    await set(k, v);
  };
  await assert.rejects(make().flushQueue("a"), /quota/);
  store.setItem = set;
  assert.deepEqual(await make().loadQueue("a"), rows);
  assert.equal((await make().flushQueue("a")).sent, 1);
});
test("fila: erro de leitura, recibo inválido e legado sem versão nunca descartam a coleta", async () => {
  const { make, store, data } = fixture();
  const legacy = {
    ...km,
    kind: "afericao",
    km: undefined,
    grooveExt: 1,
    grooveCenter: 1,
    grooveInt: 1,
    pressurePsi: 90,
    mutationId: randomUUID(),
    attempts: 0,
    observedAt: new Date().toISOString(),
  };
  data.set("syswork.queue.a", JSON.stringify([legacy]));
  let calls = 0;
  const q = make(async () => {
    calls++;
    return { state: "registrada", id: randomUUID() };
  });
  await q.enqueue("a", km);
  assert.equal((await q.flushQueue("a")).remaining.length, 2);
  assert.equal(calls, 1);
  store.getItem = async () => {
    throw Error("storage");
  };
  await assert.rejects(q.enqueue("a", km), /storage/);
});
test("offline: restringe origem, vínculo, perfil, expiração, relógio e janela de quatro horas", () => {
  const checked = Date.now(),
    origin = "staging";
  const me = {
    member: "a",
    actor: "user",
    tenant: "org",
    branch: "branch",
    role: "gestor_frota",
    segment: "transportadora",
    expires_at: new Date(checked + 8 * 3600000).toISOString(),
    memberships: [],
    name: "A",
    unit: "B",
    org: "C",
  };
  const g = { me, checked, origin };
  assert.ok(validGrant(g, "a", origin, checked));
  for (const time of [checked - 1, checked + 4 * 3600000])
    assert.ok(!validGrant(g, "a", origin, time));
  assert.ok(!validGrant(g, "b", origin, checked));
  assert.ok(!validGrant(g, "a", "other", checked));
  for (const change of [
    { role: "motorista" },
    { segment: "oficina" },
    { expires_at: "?" },
    { expires_at: new Date(checked).toISOString() },
  ])
    assert.ok(
      !validGrant({ ...g, me: { ...me, ...change } }, "a", origin, checked),
    );
});
