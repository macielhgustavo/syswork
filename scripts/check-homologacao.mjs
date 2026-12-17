// Executar contra a demonstração local iniciada com "node scripts/start.mjs homologacao".
import assert from "node:assert/strict";
process.loadEnvFile(".env");
const base = "http://127.0.0.1:3000/api/v1";
assert.equal(process.env.APP_MODE, "demo");
const headers = {
  "Content-Type": "application/json",
  "X-Syswork-Request": "1",
};
const call = (path, init) =>
  fetch(base + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
for (const [user, role] of [
  ["gestor", "gestor_frota"],
  ["financeiro", "financeiro"],
  ["motorista", "motorista"],
  ["manutencao", "tecnico_frota"],
]) {
  const login = await call("/login", {
    method: "POST",
    headers:
      user === "motorista"
        ? headers
        : { ...headers, Origin: new URL(base).origin },
    body: JSON.stringify({
      email: user + "@rotaazul.example",
      password: process.env.DEMO_PASSWORD,
    }),
  });
  assert.ok(login.ok, user + " · HTTP " + login.status);
  const Cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(Cookie?.startsWith("sw_session="));
  const session = { ...headers, Cookie };
  try {
    const me = await (await call("/me", { headers: session })).json();
    assert.equal(me.role, role);
    const res = await call("/frota/operations", {
      headers: { ...session, "X-Syswork-Member": me.member },
    });
    assert.equal(res.status, 200);
    const board = await res.json();
    assert.ok(Array.isArray(board.orders) && Array.isArray(board.shifts));
    const supplies = await call("/frota/supplies", {
      headers: { ...session, "X-Syswork-Member": me.member },
    });
    if (user === "gestor" || user === "financeiro") {
      assert.equal(supplies.status, 200);
      const data = await supplies.json();
      assert.ok(
        [data.fills, data.entries, data.purchases, data.balances].every(
          Array.isArray,
        ),
      );
    } else {
      assert.equal(supplies.status, 403);
      assert.deepEqual(board.drivers, []);
      assert.ok(board.orders.every((order) => !("cost" in order)));
    }
    console.log(role + " · sessão e painel OK");
  } finally {
    const logout = await call("/logout", { method: "POST", headers: session });
    assert.ok(logout.ok);
  }
}
