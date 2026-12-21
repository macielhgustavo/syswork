import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createOutbox } from "../apps/mobile/src/outbox";
import { validGrant } from "../apps/mobile/src/session";
const target = randomUUID();
const km = { target, kind: "km" as const, km: 100, label: "KM" };
const ack = async () => ({ id: target, state: "registrada" });
function fixture() {
  const data = new Map<string, string>();
  const store = {
    async getItem(k: string) {
      return data.get(k) ?? null;
    },
    async setItem(k: string, v: string) {
      data.set(k, v);
    },
  };
  return {
    data,
    store,
    make: (send: Parameters<typeof createOutbox>[2] = ack) =>
      createOutbox(store, randomUUID, send),
  };
}
test("fila: 60 coletas concorrentes, reinício, descarte e isolamento", async () => {
  const { make } = fixture(),
    q = make();
  await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      q.enqueue(i % 2 ? "b" : "a", { ...km, km: i }),
    ),
  );
  const rows = await make().loadQueue("a");
  assert.equal(new Set(rows.map((i) => i.mutationId)).size, 30);
  assert.ok(rows.every((i) => i.km! % 2 === 0));
  await Promise.all([
    q.removeFromQueue("a", rows[0].mutationId),
    q.enqueue("a", km),
  ]);
  assert.equal((await q.loadQueue("a")).length, 30);
  assert.equal((await q.flushQueue("a")).sent, 30);
  assert.equal((await q.loadQueue("b")).length, 30);
});
test("fila: envios simultâneos compartilham voo e preservam inclusão durante POST", async () => {
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const start = new Promise<void>((r) => (started = r));
  const ids: unknown[] = [];
  const q = fixture().make(async (m, body) => {
    assert.equal(m, "a");
    ids.push(body.mutationId);
    started();
    await gate;
    return ack();
  });
  const [first] = await q.enqueue("a", km);
  const flush = q.flushQueue("a");
  await start;
  await assert.rejects(q.removeFromQueue("a", first.mutationId));
  await q.enqueue("a", km);
  assert.equal(flush, q.flushQueue("a"));
  release();
  assert.equal((await flush).sent, 2);
  assert.equal(new Set(ids).size, 2);
  assert.equal((await q.loadQueue("a")).length, 0);
});
test("fila: resposta perdida preserva versão, horário e UUID no replay, conflito confirmado sai", async () => {
  const { make } = fixture();
  const calls: unknown[] = [];
  const q = make(async (_, body) => {
    calls.push(body);
    throw Error("offline");
  });
  await q.enqueue("a", {
    kind: "afericao",
    target,
    label: "A",
    baseVersion: 4,
    grooveCenter: 10,
    grooveExt: 12,
    grooveInt: 13,
    pressurePsi: 90,
  });
  assert.equal((await q.flushQueue("a")).remaining[0].attempts, 1);
  const next = make(async (_, body) => {
    assert.deepEqual(body, calls[0]);
    return { state: "conflito", id: randomUUID() };
  });
  assert.deepEqual(await next.flushQueue("a"), {
    sent: 0,
    conflicts: 1,
    remaining: [],
  });
});
test("fila: restaura réplica e bloqueia sobrescrita de dados ilegíveis", async () => {
  const { make, data } = fixture();
  const initial = await make().enqueue("a", km);
  const k = "syswork.queue.a.0";
  data.set(k, "{");
  assert.deepEqual(await make().loadQueue("a"), initial);
  data.set(k + ".copy", "null");
  await assert.rejects(make().enqueue("a", km));
  assert.equal(data.get(k), "{");
});
test("fila: falha no commit local após recibo permite replay idempotente", async () => {
  const { make, store } = fixture();
  const rows = await make().enqueue("a", km);
  const set = store.setItem;
  store.setItem = async (k, v) => {
    if (k === "syswork.queue.a") throw Error("quota");
    await set(k, v);
  };
  await assert.rejects(make().flushQueue("a"), /quota/);
  store.setItem = set;
  assert.deepEqual(await make().loadQueue("a"), rows);
  assert.equal((await make().flushQueue("a")).sent, 1);
});
test("fila: erro de leitura, recibo inválido e legado sem versão nunca descartam a coleta", async () => {
  const { make, store, data } = fixture();
  const legacy = {
    ...km,
    kind: "afericao",
    km: undefined,
    grooveExt: 1,
    grooveCenter: 1,
    grooveInt: 1,
    pressurePsi: 90,
    mutationId: randomUUID(),
    attempts: 0,
    observedAt: new Date().toISOString(),
  };
  data.set("syswork.queue.a", JSON.stringify([legacy]));
  let calls = 0;
  const q = make(async () => {
    calls++;
    return { state: "registrada", id: randomUUID() };
  });
  await q.enqueue("a", km);
  assert.equal((await q.flushQueue("a")).remaining.length, 2);
  assert.equal(calls, 1);
  store.getItem = async () => {
    throw Error("storage");
  };
  await assert.rejects(q.enqueue("a", km), /storage/);
});
test("offline: restringe origem, vínculo, perfil, expiração, relógio e janela de quatro horas", () => {
  const checked = Date.now(),
    origin = "staging";
  const me = {
    member: "a",
    actor: "user",
    tenant: "org",
    branch: "branch",
    role: "gestor_frota",
    segment: "transportadora",
    expires_at: new Date(checked + 8 * 3600000).toISOString(),
    memberships: [],
    name: "A",
    unit: "B",
    org: "C",
  };
  const g = { me, checked, origin };
  assert.ok(validGrant(g, "a", origin, checked));
  for (const time of [checked - 1, checked + 4 * 3600000])
    assert.ok(!validGrant(g, "a", origin, time));
  assert.ok(!validGrant(g, "b", origin, checked));
  assert.ok(!validGrant(g, "a", "other", checked));
  for (const change of [
    { role: "tecnico" },
    { segment: "oficina" },
    { expires_at: "?" },
    { expires_at: new Date(checked).toISOString() },
  ])
    assert.ok(
      !validGrant({ ...g, me: { ...me, ...change } }, "a", origin, checked),
    );
});

test("API nativa: boot sem rede, consulta local, troca de vínculo, revogação e saída", async (t) => {
  const secure = new Map<string, string>(),
    local = new Map<string, string>();
  const adapters: Record<string, unknown> = {
    "expo-secure-store": {
      getItemAsync: async (k: string) => secure.get(k) ?? null,
      setItemAsync: async (k: string, v: string) => secure.set(k, v),
      deleteItemAsync: async (k: string) => secure.delete(k),
    },
    "../apps/mobile/src/protected-store": { protectedStore:{
      getItem: async (k: string) => local.get(k) ?? null,
      setItem: async (k: string, v: string) => local.set(k, v),
    }},
  };
  for (const [name, exports] of Object.entries(adapters)) {
    const path = require.resolve(name);
    require.cache[path] = { exports, loaded: true } as NodeJS.Module;
    t.after(() => {
      delete require.cache[path];
    });
  }
  function boot(): typeof import("../apps/mobile/src/api") {
    const path = require.resolve("../apps/mobile/src/api");
    delete require.cache[path];
    return require(path);
  }
  let offline = false,
    revoked = false,
    member = "a";
  const user = {
    actor: "alex",
    tenant: "x",
    role: "gestor_frota",
    segment: "transportadora",
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    memberships: [{ id: "a" }, { id: "b" }],
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (offline) throw new TypeError("offline");
    if (revoked) return Response.json({}, { status: 401 });
    const headers = new Headers(init.headers);
    if (url.endsWith("/switch")) {
      assert.equal(headers.get("X-Syswork-Member"), "a");
      member = "b";
    }
    if (url.endsWith("/login") || url.endsWith("/switch"))
      return Response.json({ ok: true,accessToken:member.repeat(64) });
    if (url.endsWith("/me"))
      return Response.json({ ...user, member, branch: member });
    assert.equal(headers.get("X-Syswork-Member"), member);
    assert.equal(init.credentials,"omit");
    assert.equal(headers.get("Cookie"), null);
    assert.equal(headers.get("Authorization"),"Bearer "+member.repeat(64));
    return Response.json({ rows: [{ id: target, cpk: 15, actor: "private" }] });
  });
  let app = boot();
  await assert.rejects(app.restoreSession());
  await app.api.login("user@example.test", "test");
  await app.api.tires();
  offline = true;
  app = boot();
  await app.restoreSession();
  assert.equal((await app.verify(true)).member, "a");
  assert.deepEqual(await app.api.tires(), [{ id: target }]);
  offline = false;
  await app.api.switchMember("b");
  await assert.rejects(app.api.reading("a", {}), { status: 403 });
  offline = true;
  await assert.rejects(app.api.tires(), { status: 0 });
  offline = false;
  revoked = true;
  await assert.rejects(app.verify(true), { status: 401 });
  assert.ok(!app.authorized("b"));
  await assert.rejects(boot().restoreSession());
  revoked = false;
  await app.api.login("user@example.test", "test");
  offline = true;
  await app.api.logout();
  await assert.rejects(boot().restoreSession());
});

test("checklist offline mantém evidência, respostas e versão em reinício e reenvio",async()=>{
 const {make}=fixture();
 const item={kind:"check" as const,target,shift:randomUUID(),template:randomUUID(),label:"Pré-viagem",answers:[false,"revisar",5],issue:"ruído",severity:"critica" as const,photo:"a".repeat(12000)};
 const [saved]=await make().enqueue("a",item);
 await assert.rejects(make().enqueue("a",item),/na fila/);
 const offline=make(async()=>{throw Error("Rede indisponível")});
 assert.equal((await offline.flushQueue("a")).remaining.length,1);
 const q=make(async(member,body)=>{
  assert.equal(member,"a");assert.equal(body.mutationId,saved.mutationId);
  assert.equal(body.template,item.template);assert.equal(body.photo,item.photo);
  assert.deepEqual(body.answers,item.answers);
  return {id:randomUUID(),state:"registrada"};
 });
 assert.deepEqual(await q.flushQueue("a"),{sent:1,conflicts:0,remaining:[]});
});

test("Navegação nativa: telas permitidas, aba inicial válida e ausência de texto entre rotas", (t)=>{
 const React=require("react");
 let role="motorista";
 const tabs={Navigator:"navigator",Screen:"screen"};
 const stub=(name:string,exports:object)=>{
   const path=require.resolve(name);
   const old=require.cache[path];
   require.cache[path]={exports,loaded:true} as NodeJS.Module;
   t.after(()=>{if(old)require.cache[path]=old;else delete require.cache[path]});
 };
 stub("react-native-svg",{});
 stub("@react-navigation/bottom-tabs",{createBottomTabNavigator:()=>tabs});
 stub("@react-navigation/native-stack",{createNativeStackNavigator:()=>tabs});
 stub("@expo-google-fonts/geist",{useFonts:()=>[true]});
 stub("../apps/mobile/src/auth",{useAuth:()=>({me:{member:"a",role},queue:[]}),AuthProvider:"auth"});
 const palette = { colors: {}, dark: false };
 stub("../apps/mobile/src/theme",{
   font:{}, Theme:{Provider:"theme"}, useAppearance:()=>palette, useTheme:()=>palette,
   themed:(build: (colors:object)=>object)=>()=>build(palette.colors),
 });
 stub("@react-navigation/native",{DefaultTheme:{colors:{}},DarkTheme:{colors:{}}});
 for(const name of ["expo-status-bar","react-native","react-native-safe-area-context","../apps/mobile/src/components",...["Field","Home","Login","Settings","Sync","Tires","Vehicles"].map(x=>"../apps/mobile/src/screens/"+x)])stub(name,{});
 stub("react-native",{useWindowDimensions:()=>({width:390,fontScale:1})});
 stub("react-native-safe-area-context",{useSafeAreaInsets:()=>({bottom:28})});
 stub("../apps/mobile/src/craft",{Motion:{Provider:"motion"},useMotionPreference:()=>true});
 stub("react",{...React,useContext:()=>true});
 const app=require("../apps/mobile/App").default;
 const root=app().props.children.props.children[1].props.children.props.children.type;
 const names=(elements:unknown):string[]=>React.Children.toArray(elements).flatMap((child:any)=>{
   assert.ok(React.isValidElement(child));
   if(child.type===React.Fragment)return names(child.props.children);
   assert.equal(child.type,tabs.Screen);
   return [child.props.name];
 });
 for(const [profile,expected] of Object.entries({
   motorista:["Campo","Sincronizar","Ajustes"],
   gestor_frota:["Inicio","Veiculos","Pneus","Campo","Ajustes"],
   borracheiro:["Inicio","Veiculos","Pneus","Ajustes"],
   financeiro:["Inicio","Veiculos","Pneus","Ajustes"]
 })){
   role=profile;
   palette.dark = true;
   const tabProps=()=>{
     const stack=root().props.children.props;
     const routes=names(stack.children);
     const collect=profile==="gestor_frota"||profile==="borracheiro";
     assert.equal(routes.includes("Sincronizar"),collect);
     assert.equal(routes.includes("Inspection"),collect);
     for(const detail of ["TireDetail","VehicleDetail"])assert.equal(routes.includes(detail), profile!=="motorista");
     assert.equal(routes[0],"Patio");
     return stack.children[0].props.component().props;
   };
   const nightProps=tabProps();
   assert.deepEqual(names(nightProps.children),expected);
   palette.dark = false;
   const props=tabProps();
   assert.deepEqual(names(props.children),expected);
   assert.equal(props.initialRouteName,profile==="motorista"?"Campo":"Inicio");
 }
});

test("abastecimento parcial mantém comprovante e chave após queda de rede",async()=>{
 const {make}=fixture()
 const item={kind:"fuel" as const,shift:randomUUID(),target,label:"Abastecer",km:5000,ml:10123,cents:5070,receipt:"N23",supplier:"Posto",photo:"a".repeat(500),full:false}
 const [saved]=await make().enqueue("a",item)
 await assert.rejects(make().enqueue("a",item),/na fila/)
 assert.equal((await make(async()=>{throw Error("offline")}).flushQueue("a")).remaining.length,1)
 const q=make(async(_,body)=>{assert.equal(body.mutationId,saved.mutationId);assert.equal(body.ml,item.ml);assert.equal(body.photo,item.photo);assert.equal(body.full,false);return {id:randomUUID(),state:"registrada"}})
 assert.equal((await q.flushQueue("a")).sent,1)
})

import {tireLabel,parseTireLabel} from "../packages/domain/tire-qr";
import {toQR} from "toqr";
import jsQR from "jsqr";
test("QR: matriz impressa, margem, decodificação e dados inválidos",()=>{
 const id=randomUUID(), tag=tireLabel(id);
 const matrix=toQR(tag,3), side=Math.sqrt(matrix.length), size=(side+8)*6;
 const pixels=new Uint8ClampedArray(size*size*4).fill(255);
 for(let y=0;y<side*6;y++)for(let x=0;x<side*6;x++){
 if(matrix[Math.floor(y/6)*side+Math.floor(x/6)]){
 const start=((y+24)*size+x+24)*4;
 pixels.fill(0,start,start+3);
 }
 }
 assert.equal(parseTireLabel(jsQR(pixels,size,size)!.data),id);
 assert.notEqual(tireLabel(randomUUID()),tag);
 for(const wrong of [id,tag+" ",tag+"?token=x","https://example.com/"+tag,"syswork:tire:v1:0",tag+tag])assert.equal(parseTireLabel(wrong),null);
});
test("publicação atômica: erro mantém lote anterior e réplica recupera após reinício",async()=>{
 const {data,store,make}=fixture();
 const [first]=await make().enqueue("a",km);
 let fault=true;
 const q=createOutbox({...store,async commit(rows:[string,string][]){
 if(fault)throw Error("disco");
 assert.equal(rows.length,3);
 for(const [key,v] of rows)data.set(key,v);
 }},randomUUID,ack);
 await assert.rejects(q.enqueue("a",{...km,km:105}),/disco/);
 assert.equal((await make().loadQueue("a"))[0].mutationId,first.mutationId);
 fault=false;
 await q.enqueue("a",{...km,km:106});
 data.set("syswork.queue.a."+data.get("syswork.queue.a"),"{");
 assert.deepEqual((await make().loadQueue("a")).map(i=>i.km),[100,106]);
});

test("o rascunho só é baixado no commit que publica a coleta",async()=>{
 const {data,store,make}=fixture();
 const key="syswork.draft.escala-a";
 data.set(key,"pendente");
 let failed=true;
 const q=createOutbox({...store,async commit(rows:[string,string][]){
 assert.deepEqual(rows.at(-1),[key,"null"]);
 if(failed)throw Error("rollback");
 for(const [k,v] of rows)data.set(k,v);
 }},randomUUID,ack);
 await assert.rejects(q.enqueue("a",km,key),/rollback/);
 assert.equal(data.get(key),"pendente");
 assert.equal((await make().loadQueue("a")).length,0);
 failed=false;
 await q.enqueue("a",km,key);
 assert.equal(data.get(key),"null");
 assert.equal((await make().loadQueue("a")).length,1);
});

test("fila sem ponteiro: qualquer fragmento impede sobrescrita e envio", async () => {
  for (const suffix of [".0", ".1", ".0.copy", ".1.copy"]) {
    const { make, data } = fixture();
    const q = make();
    await q.enqueue("a", km);
    await q.enqueue("a", { ...km, km: 200 });
    const fragment = "syswork.queue.a" + suffix;
    for (const key of data.keys()) if (key !== fragment) data.delete(key);
    const before = new Map(data);
    await assert.rejects(q.flushQueue("a"), /Ponteiro/);
    await assert.rejects(q.enqueue("a", km), /Ponteiro/);
    assert.deepEqual(data, before);
  }
});

test("fila: recibo de conflito sem UUID preserva a leitura para nova tentativa", async () => {
  const { make } = fixture();
  const q = make(async () => ({ id: "?", state: "conflito" }));
  const [first] = await q.enqueue("a", km);
  const result = await q.flushQueue("a");
  assert.equal(result.conflicts, 0);
  assert.equal(result.remaining[0].lastError, "Confirmação inválida.");
  const retry = make(async (_, body) => {
    assert.equal(body.mutationId, first.mutationId);
    return ack();
  });
  assert.equal((await retry.flushQueue("a")).sent, 1);
});

test("migração: lote antigo não substitui a réplica atual quando falta o original", async () => {
  const old = fixture();
  await old.make().enqueue("a", km);
  const current = fixture();
  const boot = () => createOutbox(
    { ...current.store, getLegacyItem: old.store.getItem },
    randomUUID,
    ack,
  );
  const q = boot();
  assert.equal((await q.loadQueue("a")).length, 1);
  await q.enqueue("a", { ...km, km: 200 });
  await q.enqueue("a", { ...km, km: 300 });
  const key = "syswork.queue.a";
  current.data.delete(key + ".0");
  assert.deepEqual((await boot().loadQueue("a")).map((i) => i.km), [100, 200, 300]);
  current.data.delete(key);
  await assert.rejects(boot().loadQueue("a"), /Ponteiro/);
});

import { roundSteps } from "../apps/mobile/src/round";
test("ronda mantém versão e ordem sem repetir pendências, estepes ou posições inconsistentes", () => {
  const slot=(code:string)=>({code,axle:1,tire:{position:code,id:code,fire_number:"TX-"+code,version:3,status:"montado"}});
  const steps=roundSteps([slot("1E"),slot("1D"),slot("1D"),{...slot("E1"),kind:"estepe"},
    {...slot("2D"),code:"2E"},{code:"3D"},slot("3E")],
    [{target:"1E",kind:"afericao"},{target:"3E",kind:"km"}]);
  assert.deepEqual(steps.map(x=>[x.code,x.baseVersion]),[["1D",3],["3E",3]]);
});

import { measureErrors, parseGroove } from "../apps/mobile/src/measurement";
import { inspection } from "../packages/domain/frota";

test("ronda: vírgula decimal, limite legal e extremos sem arredondar entrada inválida", () => {
  assert.equal(parseGroove("1,6"),16);
  assert.equal(parseGroove("1.5"),15);
  assert.equal(parseGroove("0"),0);
  assert.equal(parseGroove("30,0"),300);
  for(const v of [" ",".5","1,55","16,","-1","30.1","1e1","12 mm"]) assert.equal(parseGroove(v),null);
  assert.equal(inspection([16,16,20],0).belowLegal,false);
  assert.equal(inspection([16,15,20],200).belowLegal,true);
  const valid={ext:"1,6",center:"1.5",int:"30",pressure:"0",odometer:""};
  assert.deepEqual(measureErrors(valid),{});
  assert.deepEqual(Object.keys(measureErrors({...valid,ext:"",pressure:"200.1",odometer:"-1"})),["ext","pressure","odometer"]);
});
test("recibo em tela: distingue as mutações da mesma placa e não confirma resposta inválida", async () => {
  const {store}=fixture();
  const receipts:string[][]=[];
  const q=createOutbox(store,randomUUID,async(_,item)=>item.km===1?ack():item.km===2?{id:randomUUID(),state:"conflito"}:{id:"?",state:"registrada"},
    (...args)=>receipts.push(args));
  for(const value of [1,2,3])await q.enqueue("a",{...km,km:value});
  const [a,b,c]=await q.loadQueue("a");
  const result=await q.flushQueue("a");
  assert.deepEqual(receipts,[["a",a.mutationId,"registrada"],["a",b.mutationId,"conflito"]]);
  assert.equal(result.remaining[0].mutationId,c.mutationId);
});
test("recibo em tela: uma falha ao gravar a baixa não emite confirmação",async()=>{
  const {store}=fixture();
  let received=false;
  const q=createOutbox(store,randomUUID,ack,()=>{received=true});
  await q.enqueue("a",km);
  store.setItem=async()=>{throw Error("quota")};
  await assert.rejects(q.flushQueue("a"),/quota/);
  assert.equal(received,false);
  assert.equal((await q.loadQueue("a")).length,1);
});
