import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import test from "node:test";
import { Client } from "pg";
import { connectionOptions } from "../packages/db/connection";

test("Supavisor valida a cadeia oficial e o hostname apesar de parâmetros TLS na URL", () => {
  const options = connectionOptions(
    "postgresql://test@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=verify-full",
  );
  const ssl = options.ssl;
  assert.ok(ssl);
  assert.deepEqual(new Client(options).ssl, ssl);
  assert.equal(ssl.rejectUnauthorized, true);
  assert.ok(!("checkServerIdentity" in ssl));
  assert.equal(
    new X509Certificate(String(ssl.ca)).fingerprint256,
    "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
  );
});
test("Conexões locais e demais provedores conservam a configuração", () => {
  for (const connectionString of [
    "postgresql://localhost:5432/syswork",
    "postgresql://pooler.supabase.com.example.org/db?sslmode=verify-full",
  ]) assert.deepEqual(connectionOptions(connectionString), { connectionString });
});
