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
  "SYSWORK_MFA_ROTATION_DB_URL",
  "SYSWORK_MFA_ROTATOR_DB_URL",
  "SYSWORK_MFA_ROTATE_CONFIRM",
  "SYSWORK_CNH_ROTATION_DB_URL",
  "SYSWORK_CNH_ROTATE_CONFIRM",
  "SYSWORK_AUDIT_READER_URL",
  "SYSWORK_AUDIT_SIGNING_KEY_FILE",
  "SYSWORK_PERIMETER_MONITOR_DB_URL",
])
  delete env[key];
for(const key of Object.keys(env))if(key.startsWith("SYSWORK_AUDIT_"))delete env[key];
const workerEnv = { ...env }, webEnv = { ...env };
for (const key of Object.keys(env)) {
  if(key.startsWith("SYSWORK_PERIMETER_") || key.startsWith("SYSWORK_MFA_") || key.startsWith("SYSWORK_CNH_") || key.startsWith("SYSWORK_DOCUMENT_") || key==="SYSWORK_PHOTO_KEYS_FILE" || key==="PHOTO_SIGNING_KEY" ||
     ["SYSWORK_OPERATION_DB_URL","SYSWORK_IDENTITY_DB_URL","SYSWORK_CONSOLE_DB_URL","SYSWORK_LEAD_DB_URL"].includes(key))
    delete workerEnv[key];
  if(key.startsWith("SYSWORK_PERIMETER_") || key.startsWith("SYSWORK_MFA_") || key.startsWith("SYSWORK_CNH_") || key.startsWith("SYSWORK_DOCUMENT_") || key==="SYSWORK_PHOTO_KEYS_FILE" || key.endsWith("_DB_URL") || key==="DATABASE_URL" || key==="PHOTO_SIGNING_KEY")
    delete webEnv[key];
}
if(env.SYSWORK_DB_ISOLATION==="1")delete env.SYSWORK_WORKER_DB_URL;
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
