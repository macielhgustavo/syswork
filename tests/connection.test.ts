import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import test from "node:test";
import { Client } from "pg";
import { connectionOptions, validDeployment } from "../packages/db/connection";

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

test("Enterprise Live exige banco sintético, branch e origem exclusivos",()=>{
  const db={role:"syswork_runtime",schema:"public",database:"syswork_web_enterprise",creates:false,legacy:false};
  const env={APP_MODE:"demo",VERCEL_ENV:"preview",SYSWORK_DB_SCHEMA:"public",NEXT_PUBLIC_SYSWORK_LIVE:"1",
    VERCEL_GIT_COMMIT_REF:"integration/web-enterprise",
    APP_ORIGIN:"https://syswork-git-integration-web-enterprise-gustavos-projects-99423559.vercel.app"};
  assert.ok(validDeployment(db,env));
  for(const override of [{database:"syswork_live"},{database:"syswork"},{creates:true},{legacy:true}])
    assert.equal(validDeployment({...db,...override},env),false);
  for(const override of [{APP_MODE:"production"},{VERCEL_ENV:"production"},{VERCEL_GIT_COMMIT_REF:"main"},{APP_ORIGIN:"https://other.invalid"}])
    assert.equal(validDeployment(db,{...env,...override}),false);
});
