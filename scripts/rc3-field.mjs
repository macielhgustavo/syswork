// Ensaio opt-in de homologação. Registra uma aferição sintética, nunca em produção.
import {createOutbox} from "../apps/mobile/src/outbox.ts";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";

const base="https://syswork-git-integration-bloco-05-4-gustavos-projects-99423559.vercel.app/api/v1/";
if (process.argv[2]!=="--synthetic") throw Error("Informe --synthetic e a senha de campo pela entrada padrão.");
const password=readFileSync(0,"utf8").trim();
assert.ok(password.length>=12);
const headers={"X-Syswork-Request":"1","X-Syswork-Native":"1","Content-Type":"application/json"};
async function api(path,body,status=body?201:200){
  const res=await fetch(base+path,{method:body?"POST":"GET",headers,body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(30000)});
  console.log(path,res.status,res.headers.get("x-request-id"));
  assert.equal(res.status,status);
  return res.json();
}
const session=await api("login",{email:"campo@rotaazul.example",password});
headers.Authorization="Bearer "+session.accessToken;
try {
  const me=await api("me");
  assert.equal(me.role,"borracheiro");
  assert.equal(me.demo,true);
  headers["X-Syswork-Member"]=me.member;
  await api("activation",undefined,403);
  const tire=(await api("frota/tires?q=TX-0101")).rows.find(t=>t.fire_number==="TX-0101");
  assert.ok(tire?.version);
  const entries=new Map();
  const store={getItem:async k=>entries.get(k)??null,setItem:async(k,v)=>entries.set(k,v)};
  const queue=send=>createOutbox(store,randomUUID,send);
  const m=me.member;
  const offline=queue(async()=>{throw Error("Rede indisponível")});
  await offline.enqueue(m,{kind:"afericao",target:tire.id,label:"TX-0101",baseVersion:tire.version,grooveExt:83,grooveCenter:85,grooveInt:84,pressurePsi:104});
  const first=await offline.flushQueue(m);
  assert.equal(first.remaining.length,1);
  const mutation=first.remaining[0].mutationId;
  const send=async(member,body)=>{
    assert.equal(member,m);
    assert.equal(body.mutationId,mutation);
    return api("frota/readings",body);
  };
  const lost=queue(async(...args)=>{
    assert.equal((await send(...args)).state,"registrada");
    throw Error("Confirmação perdida");
  });
  assert.equal((await lost.flushQueue(m)).remaining.length,1);
  const online=queue(send);
  const replay=await online.flushQueue(m);
  assert.equal(replay.sent,1);
  assert.equal(replay.remaining.length,0);
  assert.equal((await online.flushQueue(m)).sent,0);
  console.log("Recibo confirmado",mutation);
} finally {
  await api("logout",{});
}
