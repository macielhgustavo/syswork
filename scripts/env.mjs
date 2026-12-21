import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const secret = () => randomBytes(24).toString("hex");
const admin = secret(),
  app = secret();
const dbPort = Number(process.env.SYSWORK_DB_PORT || 55432);
if (!Number.isInteger(dbPort) || dbPort < 1024 || dbPort > 65535)
  throw Error("Porta do banco inválida.");
const values = {
  SYSWORK_DB_PORT: dbPort,
  POSTGRES_PASSWORD: admin,
  APP_DB_PASSWORD: app,
  DATABASE_ADMIN_URL: `postgresql://syswork_owner:${admin}@127.0.0.1:${dbPort}/syswork`,
  DATABASE_URL: `postgresql://syswork_runtime:${app}@127.0.0.1:${dbPort}/syswork`,
  IDENTITY_DATABASE_URL: `postgresql://syswork_identity:${secret()}@127.0.0.1:${dbPort}/syswork`,
  DEMO_PASSWORD: secret(),
  PHOTO_SIGNING_KEY: randomBytes(32).toString("hex"),
  SYSWORK_MFA_KEY: randomBytes(32).toString("hex"),
  APP_ORIGIN: "http://localhost:3000",
  API_PORT: "3101",
  APP_MODE: "demo",
};
writeFileSync(
  ".env",
  Object.entries(values)
    .map(([key, value]) => key + "=" + value)
    .join("\n") + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log("Configuração local criada em .env com permissões 0600.");
