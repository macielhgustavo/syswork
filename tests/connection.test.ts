import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import test from "node:test";
import { Client } from "pg";
import { connectionOptions, validDeployment, serviceConnection } from "../packages/db/connection";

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

test("RC exige branch, banco e schema exclusivos e rejeita privilégios sobre outra prévia", () => {
  const env = { VERCEL_ENV:"preview", VERCEL_GIT_COMMIT_REF:"integration/bloco-05-4", SYSWORK_DB_SCHEMA:"sw_rc54" };
  const db = { database:"syswork_homolog", schema:"sw_rc54", role:"syswork_rc54", creates:false, legacy:false };
  assert.ok(validDeployment(db, env));
  for (const override of [{ database:"other" }, { schema:"syswork" }, { role:"syswork_runtime" }, { creates:true }, { legacy:true }])
    assert.equal(validDeployment({...db,...override}, env), false);
  for (const override of [{ VERCEL_ENV:"production" }, { VERCEL_GIT_COMMIT_REF:"main" }, { SYSWORK_DB_SCHEMA:"syswork" }])
    assert.equal(validDeployment(db, {...env,...override}), false);
});

test("preview não aceita credenciais do runtime de produção mesmo com schema correspondente", () => {
  const db = { role: "syswork_runtime", database: "syswork", schema: "syswork", creates: false, legacy: true };
  const env = { SYSWORK_DB_SCHEMA: "syswork", VERCEL_ENV: "production" };
  assert.ok(validDeployment(db, env));
  assert.equal(validDeployment(db, { ...env, VERCEL_ENV: "preview" }), false);
  assert.equal(validDeployment({ ...db, creates: true }, env), false);
});

test("3: isolated service configuration never falls back to a broader credential",()=>{
 const local="postgresql://syswork_operation:synthetic@127.0.0.1:5432/test";
 const env={SYSWORK_DB_NAME:"test",SYSWORK_OPERATION_DB_URL:local};
 assert.equal(serviceConnection("operation",env),local);
 assert.throws(()=>serviceConnection("identity",env));
 assert.throws(()=>serviceConnection("operation",{...env,DATABASE_URL:"postgresql://legacy:synthetic@localhost/test"}));
 assert.throws(()=>serviceConnection("operation",{...env,DATABASE_ADMIN_URL:"postgresql://admin:synthetic@localhost/test"}));
 assert.throws(()=>serviceConnection("operation",{...env,SYSWORK_DB_NAME:"other"}));
 assert.throws(()=>serviceConnection("operation",{...env,VERCEL_ENV:"preview"}));
 assert.throws(()=>serviceConnection("operation",{...env,SYSWORK_OPERATION_DB_URL:"postgresql://x:synthetic@db.example/test?sslmode=require"}));
 assert.throws(()=>serviceConnection("operation",{...env,SYSWORK_OPERATION_DB_URL:"postgresql://x@localhost/test"}));
 assert.equal(serviceConnection("operation",{...env,SYSWORK_OPERATION_DB_URL:"postgresql://x:synthetic@db.example/test?sslmode=verify-full"}),"postgresql://x:synthetic@db.example/test?sslmode=verify-full");
});
