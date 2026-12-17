// Provisionamento pelo mantenedor do banco. Nunca executado pelo servidor HTTP.
import { createHash, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { Client } from "pg";
import { email } from "../packages/contracts";
const fingerprint = (s: string) => createHash("sha256").update(s).digest("hex");
async function main() {
  const address = email.parse(process.env.SYSWORK_OPERATOR);
  const password = process.env.SYSWORK_OPERATOR_PASSWORD;
  if (
    !password ||
    password.length < 16 ||
    password.length > 100 ||
    !process.env.DATABASE_ADMIN_URL
  )
    throw Error(
      "Forneça a conexão administrativa e uma senha exclusiva com 16 a 100 caracteres por meio do gerenciador de segredos.",
    );
  if (!process.stdout.isTTY)
    throw Error("Exiba os códigos apenas em terminal privado.");
  const db = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  const codes = Array.from({ length: 12 }, () =>
    randomBytes(16).toString("hex"),
  );
  await db.connect();
  try {
    await db.query("begin");
    const row = (
      await db.query(
        "insert into platform_users(email,password) values($1,$2) returning id",
        [address, await hash(fingerprint(password), 12)],
      )
    ).rows[0];
    await db.query(
      "insert into platform_codes(owner_id,digest) select $1,unnest($2::text[])",
      [row.id, codes.map(fingerprint)],
    );
    await db.query("commit");
    console.log(
      "Guarde separadamente da senha. Cada código permite uma entrada.\n" +
        codes.join("\n"),
    );
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    await db.end();
  }
}
void main();
