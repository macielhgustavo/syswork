import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import pg from "pg";
if (existsSync(".env")) process.loadEnvFile(".env");
const mode = process.argv[2] || "integration";
const name = "sw_test_" + randomUUID().replaceAll("-", "");
const admin = new pg.Client({
  connectionString: process.env.DATABASE_ADMIN_URL,
});
const address = (url) => {
  const u = new URL(url);
  u.pathname = "/" + name;
  return u.href;
};
async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return port;
}
const apiPort = await freePort(),
  webPort = await freePort();
const env = {
  ...process.env,
  DATABASE_ADMIN_URL: address(process.env.DATABASE_ADMIN_URL),
  DATABASE_URL: address(process.env.DATABASE_URL),
  APP_MODE: "demo",
  DEMO_PASSWORD: randomUUID(),
  ATTACHMENT_LINK_TTL_SECONDS: "1",
  API_PORT: String(apiPort),
  API_URL: "http://127.0.0.1:" + apiPort + "/api/v1/",
  APP_ORIGIN: "http://127.0.0.1:" + webPort,
  PORT: String(webPort),
  NEXT_TELEMETRY_DISABLED: "1",
};
const children = [];
function start(bin, args) {
  const child = spawn(bin, args, { stdio: "inherit", env });
  children.push(child);
  return child;
}
async function run(bin, args) {
  const [code] = await once(start(bin, args), "exit");
  if (code !== 0) throw Error("Falhou: " + bin + " " + args.join(" "));
}
async function healthy(url) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await setTimeout(200);
  }
  throw Error("Serviço indisponível: " + url);
}
await admin.connect();
let created = false;
try {
  await admin.query("create database " + name);
  created = true;
  await run("node_modules/.bin/tsx", ["packages/db/migrate.ts"]);
  await run("node_modules/.bin/tsx", ["packages/db/seed.ts"]);
  start(process.execPath, ["--import", "tsx", "apps/api/src/main.ts"]);
  await healthy(env.API_URL + "health");
  if (mode === "e2e") {
    start("node_modules/.bin/next", [
      "start",
      "apps/web",
      "-p",
      String(webPort),
      "-H",
      "127.0.0.1",
    ]);
    await healthy(env.APP_ORIGIN);
    await run("node_modules/.bin/playwright", ["test"]);
  } else
    await run("node_modules/.bin/tsx", [
      "--test",
      "tests/domain.test.ts",
      "tests/api.test.ts",
    ]);
} finally {
  await Promise.all(
    children
      .filter((c) => c.exitCode === null && c.signalCode === null)
      .map((c) => {
        const exit = once(c, "exit");
        c.kill("SIGTERM");
        return exit;
      }),
  );
  if (created) await admin.query("drop database " + name + " with (force)");
  await admin.end();
}
