import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { existsSync,mkdtempSync,writeFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import net from "node:net";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import pg from "pg";
if (existsSync(".env")) process.loadEnvFile(".env");
const mode = process.argv[2] || "integration";
const name = "sw_test_" + randomUUID().replaceAll("-", "");
const adminAddress=new URL(process.env.DATABASE_ADMIN_URL);
assert.ok(["127.0.0.1","localhost","[::1]"].includes(adminAddress.hostname),"Use PostgreSQL local descartável.");
assert.equal(new URL(process.env.DATABASE_URL).host,adminAddress.host);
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
  SYSWORK_WEBAUTHN_ORIGIN: "http://localhost:"+webPort,
  SYSWORK_WEBAUTHN_RP_ID: "localhost",
  SYSWORK_DB_ISOLATION: "0",
  SYSWORK_PERIMETER_MODE:"off",
  SYSWORK_REQUIRE_PRIVILEGED_MFA: "0",
  SYSWORK_REQUIRE_CRITICAL_APPROVAL: "0",
  SYSWORK_ASSISTED_MFA_RECOVERY:"0",
  SYSWORK_MFA_KEY: randomBytes(32).toString("hex"),
  SYSWORK_MFA_CRYPTO_MODE:"legacy",
  SYSWORK_DOCUMENT_CRYPTO_MODE:"legacy",
  SYSWORK_DOCUMENT_DEPLOYMENT_ID:"",
  SYSWORK_PHOTO_KEYS_FILE:"",
  SYSWORK_CNH_ENCRYPTION_KEYS_FILE:"",
  SYSWORK_CNH_INDEX_KEYS_FILE:"",
  SYSWORK_MFA_DEPLOYMENT_ID:"",
  SYSWORK_MFA_VAULT_URL:"",
  SYSWORK_MFA_VAULT_KEY:"",
  SYSWORK_MFA_VAULT_TOKEN_FILE:"",
  SYSWORK_MFA_VAULT_CA_FILE:"",
  TEST_OPERATOR_CODE: randomUUID().replaceAll("-",""),
  ATTACHMENT_LINK_TTL_SECONDS: "1",
  API_PORT: String(apiPort),
  API_URL: "http://127.0.0.1:" + apiPort + "/api/v1/",
  APP_ORIGIN: "http://127.0.0.1:" + webPort,
  PORT: String(webPort),
  NEXT_TELEMETRY_DISABLED: "1",
};
const require = createRequire(import.meta.url);
// Executa o bin do pacote pelo próprio node: funciona em Linux e Windows sem shell.
function binOf(pkg, name) {
  const manifest = require.resolve(pkg + "/package.json");
  const { bin } = require(manifest);
  return join(dirname(manifest), typeof bin === "string" ? bin : bin[name]);
}
const children = [];
function start(bin, args, childEnv = env) {
  const child = spawn(process.execPath, [bin, ...args], {
    stdio: "inherit",
    env: childEnv,
  });
  children.push(child);
  return child;
}
async function run(bin,args,childEnv=env) {
  const [code] = await once(start(bin,args,childEnv), "exit");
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
const provisioned=[];
let serviceEnv,rotationUrl,cnhRotationUrl;
let documentMount,perimeterMount,perimeterUrl,monitorUrl;
try {
  await admin.query("create database " + name);
  created = true;
  await run("--import", ["tsx","packages/db/migrate.ts"]);
  await run("--import", ["tsx","packages/db/seed.ts"]);
  if (mode === "integration") await run("scripts/security-db-negative.mjs", []);
  // Cluster-local synthetic service credentials, never persisted to .env. The
  // migration itself creates NOLOGIN roles; this grants temporary logins only.
  const credentials={};
  for(const key of ["operation","identity","console","worker","lead","perimeter",...(mode==="integration"?["mfa_rotator","cnh_rotator","perimeter_monitor"]:[])]){
    const role="syswork_"+key,pw=randomBytes(32).toString("hex");
    const current=(await admin.query("select rolcanlogin from pg_roles where rolname=$1",[role])).rows[0];
    // Never overwrite credentials for an existing enabled role.
    assert.ok(current&&!current.rolcanlogin,"Expected a dedicated NOLOGIN migration role");
    await admin.query("alter role "+role+" login password '"+pw+"'");
    provisioned.push(role);
    const u=new URL(env.DATABASE_URL);u.username=role;u.password=pw;
    if(key==="mfa_rotator")rotationUrl=u.href;
    else if(key==="cnh_rotator")cnhRotationUrl=u.href;
    else if(key==="perimeter")perimeterUrl=u.href;
    else if(key==="perimeter_monitor")monitorUrl=u.href;
    else credentials["SYSWORK_"+key.toUpperCase()+"_DB_URL"]=u.href;
  }
  Object.assign(env,credentials,{SYSWORK_DB_NAME:name,SYSWORK_DB_SCHEMA:"public"});
  serviceEnv=(overrides={})=>({...env,...overrides,SYSWORK_DB_ISOLATION:"1",
    SYSWORK_MANAGED_ENV:"1",DATABASE_URL:"",DATABASE_ADMIN_URL:"",APP_DB_PASSWORD:"",POSTGRES_PASSWORD:""});
  const fixtures=new pg.Client({connectionString:env.DATABASE_ADMIN_URL});
  await fixtures.connect()
  try{
    await fixtures.query("with op as (insert into platform_users(email,password) select 'owner@test.example',password from accounts where email='admin@rotaazul.example' returning id) insert into platform_codes(owner_id,digest) select id,encode(sha256($1::bytea),'hex') from op",[env.TEST_OPERATOR_CODE])
  }finally{await fixtures.end()}
  if(mode==="e2e"||mode==="vercel"){
    documentMount=mkdtempSync(join(tmpdir(),"syswork-browser-docs-"));
    for(const purpose of ["PHOTO","CNH_ENCRYPTION","CNH_INDEX"]){
      const file=join(documentMount,purpose);
      writeFileSync(file,JSON.stringify({active:"test-v1",keys:{"test-v1":randomBytes(32).toString("hex")}}),{mode:0o600});
      env["SYSWORK_"+purpose+"_KEYS_FILE"]=file;
    }
    Object.assign(env,{SYSWORK_DOCUMENT_CRYPTO_MODE:"strict",SYSWORK_DOCUMENT_DEPLOYMENT_ID:"browser-synthetic",PHOTO_SIGNING_KEY:""});
  }
  {
    perimeterMount=mkdtempSync(join(tmpdir(),"syswork-perimeter-"));
    const file=join(perimeterMount,"key");
    writeFileSync(file,randomBytes(32).toString("hex"),{mode:0o600});
    const config={SYSWORK_PERIMETER_MODE:"enforce",SYSWORK_PERIMETER_PROXY:"direct",SYSWORK_PERIMETER_DEPLOYMENT_ID:"synthetic",
      SYSWORK_PERIMETER_KEY_FILE:file,SYSWORK_PERIMETER_DB_URL:perimeterUrl};
    if(mode!=="integration")Object.assign(env,{...config,SYSWORK_PERIMETER_MODE:"observe"});
    else{
      const p1=await freePort(),p2=await freePort(),p3=await freePort();
      const api1="http://127.0.0.1:"+p1+"/api/v1/",api2="http://127.0.0.1:"+p2+"/api/v1/",api3="http://127.0.0.1:"+p3+"/api/v1/";
      const replica1=start("--import",["tsx","apps/api/src/main.ts"],serviceEnv({...config,API_PORT:String(p1)}));
      const replica2=start("--import",["tsx","apps/api/src/main.ts"],serviceEnv({...config,API_PORT:String(p2)}));
      const replica3=start("--import",["tsx","apps/api/src/main.ts"],serviceEnv({...config,SYSWORK_PERIMETER_MODE:"observe",API_PORT:String(p3)}));
      try{
        await healthy(api1+"health");await healthy(api2+"health");await healthy(api3+"health");
        await run("--import",["tsx","--test","tests/perimeter.test.ts"],{...env,...config,SYSWORK_PERIMETER_MONITOR_DB_URL:monitorUrl,PERIMETER_API1:api1,PERIMETER_API2:api2,PERIMETER_API_OBSERVE:api3});
      }finally{
        await Promise.all([replica1,replica2,replica3].filter(c=>c.exitCode===null&&c.signalCode===null).map(c=>{const exit=once(c,"exit");c.kill("SIGTERM");return exit}));
      }
    }
  }
  if (mode === "vercel") {
    Object.assign(env, {
      VERCEL: "1",
      SYSWORK_DB_SCHEMA: "public",
      CRON_SECRET: randomUUID(),
      API_URL: env.APP_ORIGIN + "/api/v1/",
    });
  } else {
    start("--import", ["tsx", "apps/api/src/main.ts"],serviceEnv());
    await healthy(env.API_URL + "health");
    if(mode==="integration"){
      const policyPort=await freePort();
      start("--import",["tsx","apps/api/src/main.ts"],serviceEnv({API_PORT:String(policyPort),SYSWORK_REQUIRE_PRIVILEGED_MFA:"1"}));
      env.POLICY_API_URL="http://127.0.0.1:"+policyPort+"/api/v1/";
      await healthy(env.POLICY_API_URL+"health");
      const criticalPort=await freePort();
      start("--import",["tsx","apps/api/src/main.ts"],serviceEnv({API_PORT:String(criticalPort),SYSWORK_REQUIRE_CRITICAL_APPROVAL:"1",SYSWORK_ASSISTED_MFA_RECOVERY:"1"}));
      env.CRITICAL_API_URL="http://127.0.0.1:"+criticalPort+"/api/v1/";
      await healthy(env.CRITICAL_API_URL+"health");
    }
  }
  if (mode === "e2e" || mode === "vercel") {
    start(binOf("next", "next"), [
      "start",
      "apps/web",
      "-p",
      String(webPort),
      "-H",
      "127.0.0.1",
    ],serviceEnv());
    await healthy(env.APP_ORIGIN);
    if (mode === "vercel") {
      await healthy(env.API_URL + "health");
      // Uma prévia mal configurada deve ser diagnosticável sem divulgar a causa ao visitante.
      const port = String(await freePort());
      const isolated = start(binOf("next", "next"),
        ["start", "apps/web", "-p", port, "-H", "127.0.0.1"],
        serviceEnv({PORT:port,SYSWORK_OPERATION_DB_URL:"",PHOTO_SIGNING_KEY:"",SYSWORK_PHOTO_KEYS_FILE:""}));
      const origin = "http://127.0.0.1:" + port;
      await healthy(origin);
      const failure = await fetch(origin + "/api/v1/health");
      assert.equal(failure.status, 503);
      assert.match(failure.headers.get("cache-control") || "", /no-store/);
      const correlationId = failure.headers.get("x-request-id");
      assert.match(correlationId || "", /^[a-f0-9-]{36}$/);
      assert.deepEqual(await failure.json(), {
        code: "INDISPONIVEL", message: "API temporariamente indisponível.", correlationId,
      });
      isolated.kill("SIGTERM");
      await once(isolated, "exit");
      const spec = await (await fetch(env.API_URL + "openapi.json")).json();
      assert.ok(spec.paths["/frota/vehicles/{id}/tire-swaps"].post);
      const denied = await fetch(env.API_URL + "login", {
        method: "POST",
        headers: { origin: "https://other.invalid", "x-syswork-request": "1" },
      });
      assert.equal(denied.status, 403);
      const cron = env.APP_ORIGIN + "/api/cron/outbox";
      assert.equal((await fetch(cron)).status, 401);
      const run = await fetch(cron, {
        headers: { authorization: "Bearer " + env.CRON_SECRET },
      });
      assert.equal(run.status, 200);
      assert.match(run.headers.get("x-request-id") || "", /^[a-f0-9-]{36}$/);
      assert.match(run.headers.get("cache-control") || "", /no-store/);
      const result=await run.json();
      assert.ok(result.processed>0);
      assert.equal(result.alerts.failed,0,"Worker isolado não deve falhar na avaliação de sinais");
      assert.ok(result.alerts.processed>0);
    }
    await run(binOf("@playwright/test", "playwright"), ["test"]);
    // Separate policy-enabled UI, same disposable synthetic DB. Its actors
    // and branch are newly created, never shared with pilot accounts.
    const criticalWeb=await freePort(),criticalApi=await freePort();
    const criticalEnv={...env,PORT:String(criticalWeb),API_PORT:String(criticalApi),
      APP_ORIGIN:"http://127.0.0.1:"+criticalWeb,SYSWORK_WEBAUTHN_ORIGIN:"http://localhost:"+criticalWeb,
      SYSWORK_REQUIRE_CRITICAL_APPROVAL:"1",SYSWORK_ASSISTED_MFA_RECOVERY:"1",
      API_URL:mode==="vercel"?"http://127.0.0.1:"+criticalWeb+"/api/v1/":"http://127.0.0.1:"+criticalApi+"/api/v1/"};
    if(mode!=="vercel"){
      start("--import",["tsx","apps/api/src/main.ts"],serviceEnv(criticalEnv));
      await healthy(criticalEnv.API_URL+"health");
    }
    start(binOf("next","next"),["start","apps/web","-p",String(criticalWeb),"-H","127.0.0.1"],serviceEnv(criticalEnv));
    await healthy(criticalEnv.APP_ORIGIN);
    await run(binOf("@playwright/test","playwright"),["test","--config=playwright.critical.config.ts"],criticalEnv);
  } else {
    await run("--import", ["tsx",
      "--test",
      "tests/domain.test.ts",
      "tests/connection.test.ts",
      "tests/audit-checkpoint.test.ts",
      "tests/mfa-crypto.test.ts",
      "tests/document-crypto.test.ts",
      "tests/audit-chain.test.ts",
      "tests/plist-compat.test.ts",
      "tests/perimeter-policy.test.ts",
      "tests/service-boundaries.test.ts",
      "tests/frota-domain.test.ts",
      "tests/truck-geometry.test.ts",
      "tests/mobile.test.ts",
      "tests/mfa.test.ts",
      "tests/passkeys.test.ts",
      "tests/critical-security.test.ts",
      "tests/api.test.ts",
      "tests/frota-api.test.ts",
    ]);
    // Run rotation last: earlier tests deliberately use legacy factors.
    await run("--import",["tsx","--test","tests/mfa-rotation.test.ts"],{...env,SYSWORK_MFA_ROTATION_DB_URL:rotationUrl});
    await run("--import",["tsx","--test","tests/cnh-rotation.test.ts"],{...env,SYSWORK_CNH_ROTATION_DB_URL:cnhRotationUrl});
  }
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
  for(const role of provisioned)await admin.query("alter role "+role+" nologin password null");
  await admin.end();
  if(documentMount)rmSync(documentMount,{recursive:true,force:true});
  if(perimeterMount)rmSync(perimeterMount,{recursive:true,force:true});
}
