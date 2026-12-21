import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
const local = process.argv[2] === "homologacao";
if (local) {
  const db = new URL(process.env.DATABASE_URL);
  if (process.env.APP_MODE !== "demo" || process.env.VERCEL ||
      db.hostname !== "127.0.0.1" || db.search || db.pathname !== "/syswork") {
    throw Error("Use apenas o banco de demonstração local para homologação USB.");
  }
  process.env.APP_ORIGIN = "http://127.0.0.1:3000";
  process.env.PORT = "3000";
  process.env.API_PORT = "3101";
}
const dev = process.argv[2] === "dev";
const children = [];
let closing = false;
function stop(code) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}
const env = {
  ...process.env,
  SYSWORK_MANAGED_ENV: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};
for (const key of [
  "DATABASE_ADMIN_URL",
  "APP_DB_PASSWORD",
  "POSTGRES_PASSWORD",
  "DEMO_PASSWORD",
])
  delete env[key];
const webEnv = { ...env };
const workerEnv = { ...env };
delete workerEnv.SYSWORK_MFA_KEY;
delete webEnv.SYSWORK_MFA_KEY;
delete workerEnv.IDENTITY_DATABASE_URL;
delete webEnv.IDENTITY_DATABASE_URL;
delete webEnv.DATABASE_URL;
delete webEnv.PHOTO_SIGNING_KEY;
for (const [args, childEnv] of [
  [["--import", "tsx", "apps/api/src/main.ts"], env],
  [["--import", "tsx", "apps/worker/src/main.ts"], workerEnv],
  [
    [
      "node_modules/next/dist/bin/next",
      dev ? "dev" : "start",
      "apps/web",
      ...(dev ? ["--webpack"] : []),
      "-H",
      local || env.SYSWORK_DISPOSABLE_DB ? "127.0.0.1" : "0.0.0.0",
      "-p",
      process.env.PORT || "3000",
    ],
    webEnv,
  ],
]) {
  const child = spawn(process.execPath, args, {
    stdio: "inherit",
    env: childEnv,
  });
  children.push(child);
  child.on("exit", (code) => stop(code ?? 1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
