import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Client} from "pg";
import {createDocumentCrypto} from "../packages/security/document-crypto";
import {rotateCnh} from "../packages/security/cnh-rotation";
import {documentKeys} from "./helpers/document-keys";
import {spawn} from "node:child_process";
import {once} from "node:events";
import net from "node:net";
import {setTimeout as wait} from "node:timers/promises";
test("4B: dedicated PostgreSQL CNH role, mixed-version conflicts, safe migration and verified retirement",async()=>{
  const adminUrl=new URL(process.env.DATABASE_ADMIN_URL!),rotatorUrl=new URL(process.env.SYSWORK_CNH_ROTATION_DB_URL!);
  assert.equal(adminUrl.hostname,"127.0.0.1");assert.match(adminUrl.pathname,/^\/sw_test_[a-f0-9]{32}$/);
  assert.equal(rotatorUrl.host,adminUrl.host);assert.equal(rotatorUrl.pathname,adminUrl.pathname);
  const db=new Client({connectionString:rotatorUrl.href}),admin=new Client({connectionString:adminUrl.href});
  const runtime=new Client({connectionString:process.env.DATABASE_URL}),op=new Client({connectionString:process.env.SYSWORK_OPERATION_DB_URL});
  const k=documentKeys();
  let api:ReturnType<typeof spawn>|undefined;
  await admin.connect();await db.connect();await runtime.connect();await op.connect();
  try{
    const scope={...(await admin.query("select m.tenant,m.branch from memberships m join accounts a on a.id=m.actor where a.email='gestor@rotaazul.example' and m.active limit 1")).rows[0],id:randomUUID()};
    const legacy=createDocumentCrypto({PHOTO_SIGNING_KEY:k.legacy});
    const value="89234567890",old=legacy.seal(value,scope);
    const env=k.env("transition"),crypto=createDocumentCrypto({...env,SYSWORK_PHOTO_KEYS_FILE:""},"cnh-maintenance");
    async function insert(id:string,doc:ReturnType<typeof legacy.seal>){
      await admin.query("insert into fleet_drivers(id,tenant,branch,name,license,suffix,fingerprint,category,expires,availability,version) values($1,$2,$3,'Synthetic driver',$4,$5,$6,'E','2099-01-01','disponivel',7)",[id,scope.tenant,scope.branch,doc.license,doc.suffix,doc.fingerprint]);
    }
    await insert(scope.id,old);
    const actor=randomUUID(),email="doc-"+actor+"@test.example";
    await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Synthetic CNH manager',password from accounts where email='gestor@rotaazul.example'",[actor,email]);
    await admin.query("insert into memberships(actor,tenant,branch,role) values($1,$2,$3,'gestor_frota')",[actor,scope.tenant,scope.branch]);
    const server=net.createServer();server.listen(0,"127.0.0.1");await once(server,"listening");
    const port=(server.address() as net.AddressInfo).port;await new Promise<void>(resolve=>server.close(()=>resolve()));
    api=spawn(process.execPath,["--import","tsx","apps/api/src/main.ts"],{env:{...process.env,...env,
      API_PORT:String(port),SYSWORK_MANAGED_ENV:"1",SYSWORK_DB_ISOLATION:"1",DATABASE_URL:"",DATABASE_ADMIN_URL:"",
      SYSWORK_CNH_ROTATION_DB_URL:"",APP_DB_PASSWORD:"",POSTGRES_PASSWORD:""},stdio:"ignore"});
    const base="http://127.0.0.1:"+port+"/api/v1/";
    let healthy=false;
    for(let i=0;i<100;i++){try{if((await fetch(base+"health")).ok){healthy=true;break}}catch{}if(api.exitCode!==null)break;await wait(100)}
    assert.ok(healthy,"transition API readiness");
    const login=await fetch(base+"login",{method:"POST",headers:{"content-type":"application/json","x-syswork-request":"1","x-forwarded-for":"198.51.100.201"},body:JSON.stringify({email,password:process.env.DEMO_PASSWORD})});
    assert.equal(login.status,201);
    const cookie=login.headers.get("set-cookie")!.split(";")[0];
    const call=(license:string)=>fetch(base+"frota/operations",{method:"POST",headers:{cookie,"x-syswork-request":"1","content-type":"application/json"},body:JSON.stringify({mutationId:randomUUID(),kind:"driver",name:"Synthetic duplicate test",operator:null,license,category:"E",expires:"2099-01-01",availability:"disponivel"})});
    assert.equal((await call(value)).status,409,"must detect the old blind index");
    const results=await Promise.all([call("89234567891"),call("89234567891")]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409],"must serialize current blind index creation");
    const created=await results.find(r=>r.ok)!.json();
    const stored=(await db.query("select license,fingerprint,suffix from fleet_drivers where id=$1",[created.id])).rows[0];
    assert.equal(crypto.open(stored,{...scope,id:created.id}),"89234567891");
    api.kill("SIGTERM");await once(api,"exit");api=undefined;
    for(const c of [runtime,op])await assert.rejects(c.query("select license from fleet_drivers"),(e:any)=>e.code==="42501");
    for(const sql of ["select name from fleet_drivers","select password from accounts","select * from audit","update fleet_drivers set suffix='9999'","update fleet_drivers set name='x'","delete from fleet_drivers"])await assert.rejects(db.query(sql),(e:any)=>e.code==="42501");
    await assert.rejects(db.query("update fleet_drivers set license=license where id=$1",[scope.id]),(e:any)=>e.code==="42501");
    const duplicate=randomUUID();await insert(duplicate,crypto.seal(value,{...scope,id:duplicate}));
    const conflict=await rotateCnh(db,crypto,"apply");assert.equal(conflict.ready,false);assert.ok(conflict.conflicts>=1);
    const protectedRow=(await db.query("select license,fingerprint from fleet_drivers where id=$1",[scope.id])).rows[0];
    assert.deepEqual(protectedRow,{license:old.license,fingerprint:old.fingerprint});
    await admin.query("delete from fleet_drivers where id=$1",[duplicate]);
    const run=async(mode:string,extra:Partial<NodeJS.ProcessEnv>={})=>{
      const p=spawn(process.execPath,["--import","tsx","scripts/security-cnh-rotate.ts",mode],{env:{...process.env,...env,SYSWORK_PHOTO_KEYS_FILE:"",DATABASE_ADMIN_URL:"",DATABASE_URL:"",SYSWORK_CNH_ROTATE_CONFIRM:"",...extra},stdio:["ignore","pipe","pipe"]});
      let out="",err="";p.stdout.on("data",b=>out+=b);p.stderr.on("data",b=>err+=b);
      const [status]=await once(p,"close");assert.ok(!out.includes(value)&&!err.includes(value));return {status,out};
    };
    assert.equal((await run("apply")).status,1);
    const plan=await run("plan");assert.equal(plan.status,1);assert.ok(JSON.parse(plan.out).old>=1);
    const migrated=await run("apply",{SYSWORK_CNH_ROTATE_CONFIRM:process.env.SYSWORK_DB_NAME});assert.equal(migrated.status,0,migrated.out);
    const strictEnv=k.env("strict"),strict=createDocumentCrypto({...strictEnv,SYSWORK_PHOTO_KEYS_FILE:""},"cnh-maintenance");
    const result=await rotateCnh(db,strict,"verify");assert.equal(result.ready,true,JSON.stringify(result));
    const row=(await db.query("select license,fingerprint,suffix,version from fleet_drivers where id=$1",[scope.id])).rows[0];
    assert.equal(row.version,7);assert.equal(row.suffix,old.suffix);assert.equal(strict.open(row,scope),value);
    const verified=await run("verify",{...strictEnv,SYSWORK_PHOTO_KEYS_FILE:""});assert.equal(verified.status,0,verified.out);
  }finally{if(api&&api.exitCode===null){api.kill("SIGTERM");await once(api,"exit")}await db.end();await admin.end();await runtime.end();await op.end();k.close()}
});
