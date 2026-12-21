import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";

// Atualização de instalações locais que antecedem a separação das conexões.
process.loadEnvFile(".env");
const db = new URL(process.env.DATABASE_URL);
if (
  process.env.APP_MODE !== "demo" ||
  process.env.VERCEL ||
  db.hostname !== "127.0.0.1" ||
  db.pathname !== "/syswork" ||
  db.username !== "syswork_runtime" ||
  db.search
)
  throw Error("Use somente na demonstração local do Compose.");
if (!process.env.IDENTITY_DATABASE_URL) {
  db.username = "syswork_identity";
  db.password = randomBytes(24).toString("hex");
  appendFileSync(".env", `\nIDENTITY_DATABASE_URL=${db.href}\n`);
  console.log("Conexão de identidade adicionada ao .env local.");
}
if (!process.env.SYSWORK_MFA_KEY) {
  appendFileSync(".env", `\nSYSWORK_MFA_KEY=${randomBytes(32).toString("hex")}\n`);
  console.log("Chave MFA adicionada à demonstração local.");
}
