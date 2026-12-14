import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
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
delete webEnv.DATABASE_URL;
delete webEnv.PHOTO_SIGNING_KEY;
for (const [args, childEnv] of [
  [["--import", "tsx", "apps/api/src/main.ts"], env],
  [["--import", "tsx", "apps/worker/src/main.ts"], env],
  [
    [
      "node_modules/next/dist/bin/next",
      dev ? "dev" : "start",
      "apps/web",
      ...(dev ? ["--webpack"] : []),
      "-H",
      env.SYSWORK_DISPOSABLE_DB ? "127.0.0.1" : "0.0.0.0",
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
