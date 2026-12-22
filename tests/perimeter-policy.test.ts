import test from "node:test";
import assert from "node:assert/strict";
import {requestPlan,validatePayload,clientNetwork,admissionSlot,concurrencyGate,kinds,PerimeterFault} from "../packages/security/perimeter-policy";
import {evaluatePerimeter,validateSnapshot,type Snapshot} from "../packages/security/perimeter-monitor";
import {perimeterConnection} from "../packages/security/perimeter-db";
const fails=(fn:()=>unknown,status:number)=>assert.throws(fn,(e:unknown)=>e instanceof PerimeterFault&&e.status===status);
test("classifica variantes de rotas e mantém limites de importação/fotos",()=>{
  assert.equal(requestPlan("POST","/api/v1/LOGIN/").traffic,"auth");
  assert.equal(requestPlan("POST","/api/v1/identity/passkeys/login/verify").bodyLimit,128*1024);
  assert.equal(requestPlan("POST","/api/v1/orders/id/photos").bodyLimit,6*1024*1024);
  assert.equal(requestPlan("POST","/api/v1/imports/clients").bodyLimit,2*1024*1024);
  assert.equal(requestPlan("GET","/api/v1/exports/orders.xlsx?a=1").traffic,"heavy");
  assert.equal(requestPlan("PATCH","/api/v1/settings").bodyLimit,256*1024);
  for(const path of ["/api/v1/%6cogin","/api/v1/a/../login","/api/v1//login","/api/v1/a%2fb","/other"])fails(()=>requestPlan("POST",path),400);
  fails(()=>requestPlan("DELETE","/api/v1/me"),405);
  fails(()=>requestPlan("GET","/api/v1/me?"+"a".repeat(8192)),414);
});
test("rejeita corpo ambíguo, comprimido, grande, GET com corpo, tipo inválido",()=>{
  const p=requestPlan("POST","/api/v1/login"),ct={"content-type":"application/json"};
  assert.equal(validatePayload(p,{...ct,"content-length":"16"}),true);
  assert.equal(validatePayload(p,{...ct,"transfer-encoding":"chunked"}),true);
  assert.equal(validatePayload(p,{"content-length":"0"}),false);
  fails(()=>validatePayload(p,{...ct,"content-length":"16385"}),413);
  fails(()=>validatePayload(p,{...ct,"content-encoding":"gzip"}),415);
  fails(()=>validatePayload(p,{...ct,"content-length":"16","transfer-encoding":"chunked"}),400);
  fails(()=>validatePayload(p,{"content-type":"text/plain","content-length":"1"}),415);
  fails(()=>validatePayload(requestPlan("GET","/api/v1/me"),{...ct,"content-length":"5"}),400);
});
test("endereço direto ignora spoofing; proxy só aceita origem única e IPv6 por /64",()=>{
  assert.equal(clientNetwork("direct","::ffff:192.0.2.4","8.8.8.8"),"192.0.2.4");
  assert.equal(clientNetwork("loopback-proxy","127.0.0.1","2001:db8::123"),clientNetwork("vercel-edge",undefined,"2001:0db8:0:0:ffff::1"));
  fails(()=>clientNetwork("loopback-proxy","192.0.2.1","8.8.8.8"),400);
  for(const h of [undefined,"192.0.2.1, 192.0.2.2",["192.0.2.1"],"invalid","fe80::1%eth0"])fails(()=>clientNetwork("vercel-edge",undefined,h),400);
});
test("HMAC determinístico por escopo e concorrência libera apenas uma vez",()=>{
  const key=Buffer.alloc(32,7),slot=admissionSlot(key,"synthetic","network","192.0.2.1");
  assert.equal(slot,admissionSlot(key,"synthetic","network","192.0.2.1"));
  assert.notEqual(slot,admissionSlot(key,"synthetic","actor","192.0.2.1"));
  assert.ok(admissionSlot(key,"synthetic","global","192.0.2.1",64)<64);
  const gate=concurrencyGate(2,{read:2,write:1,auth:1,heavy:1});
  const release=gate.acquire("heavy")!;
  assert.equal(gate.acquire("heavy"),undefined);
  const next=gate.acquire("auth")!;
  assert.equal(gate.acquire("read"),undefined);
  release();release();assert.ok(gate.acquire("read"));assert.equal(gate.acquire("read"),undefined);next();
});
test("monitor detecta abuso, regressão, baseline vencida e destino errado",()=>{
  const now=Date.now(),base:Snapshot={version:1,deployment:"test",database:"test",capturedAt:new Date(now-60000).toISOString(),
    counts:kinds.map(kind=>({kind,accepted:"100",rejected:"0",slots:1}))};
  const current=structuredClone(base);current.capturedAt=new Date(now).toISOString();
  current.counts.find(r=>r.kind==="ip_auth")!.rejected="10";
  current.counts.find(r=>r.kind==="actor_all")!.accepted="99";
  assert.deepEqual(evaluatePerimeter(base,current,now),[{code:"ABUSE_THRESHOLD",kind:"ip_auth"},{code:"COUNTER_REGRESSION",kind:"actor_all"}]);
  assert.throws(()=>evaluatePerimeter(base,base,now));
  assert.throws(()=>validateSnapshot(base,{deployment:"other",database:"test"}));
  assert.throws(()=>validateSnapshot({...base,counts:[...base.counts.slice(1),base.counts[1]]},base));
});
test("conexão não aceita fallback/admin, alvo divergente ou TLS enfraquecido",()=>{
  const env={SYSWORK_DB_ISOLATION:"1",SYSWORK_DB_NAME:"test",SYSWORK_PERIMETER_DB_URL:"postgres://syswork_perimeter:synthetic@127.0.0.1/test"};
  assert.equal(perimeterConnection("perimeter",env),env.SYSWORK_PERIMETER_DB_URL);
  assert.throws(()=>perimeterConnection("perimeter",{...env,DATABASE_URL:env.SYSWORK_PERIMETER_DB_URL}));
  assert.throws(()=>perimeterConnection("perimeter",{...env,SYSWORK_DB_NAME:"other"}));
  assert.throws(()=>perimeterConnection("perimeter",{...env,SYSWORK_PERIMETER_DB_URL:"postgres://syswork_perimeter:synthetic@example.com/test?sslmode=require"}));
});
