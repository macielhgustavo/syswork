import { disposableLogin } from "../apps/api/src/local-demo";
import test from "node:test";
import assert from "node:assert/strict";
import { lineAmount, totals, transitions } from "../packages/domain";
import { draft } from "../packages/contracts";
test("AC-03/05: centavos, arredondamento half-up e limites", () => {
  assert.equal(lineAmount(500, 45), 23);
  assert.deepEqual(
    totals(
      [
        { quantity: 1000, price: 15000 },
        { quantity: 2000, price: 4500 },
      ],
      1000,
    ),
    { subtotal: 24000, discount: 1000, total: 23000 },
  );
  for (const fn of [
    () => lineAmount(0, 10),
    () => totals([], 1),
    () => totals([], -1),
    () => lineAmount(1, -1),
  ])
    assert.throws(fn);
  assert.equal(draft.safeParse({ total: 0 }).success, false);
});
test("AC-08: estados terminais são imutáveis", () => {
  assert.deepEqual(transitions.concluida, []);
  assert.deepEqual(transitions.cancelada, []);
});

test("F1.2: hash curto só serve na demonstração descartável local e nunca em preview", () => {
  const name = "sw_local_" + "a".repeat(32);
  const origin = "http://127.0.0.1:3000";
  const env = {
    APP_MODE: "demo",
    SYSWORK_DISPOSABLE_DB: name,
    APP_ORIGIN: origin,
    DATABASE_URL: "postgresql://127.0.0.1:55432/" + name,
  };
  assert.equal(disposableLogin(env, origin), true);
  for (const change of [
    { VERCEL: "1" },
    { VERCEL_ENV: "preview" },
    { VERCEL_URL: "demo.vercel.app" },
    { APP_MODE: "production" },
    { SYSWORK_DISPOSABLE_DB: "" },
    { DATABASE_URL: "postgresql://db.example/" + name },
    { DATABASE_URL: env.DATABASE_URL + "?host=db.example" },
    { DATABASE_URL: "postgresql://127.0.0.1/syswork" },
  ])
    assert.equal(disposableLogin({ ...env, ...change }, origin), false);
  assert.equal(disposableLogin(env), false);
  assert.equal(disposableLogin(env, "https://syswork.vercel.app"), false);
});
