import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {request} from "node:http";
import {Client,Pool} from "pg";
import {admissionSlot} from "../packages/security/perimeter-policy";
import {validateSnapshot} from "../packages/security/perimeter-monitor";

test("5: quotas atômicas, papéis isolados, API replicada, stream excessivo, spoofing e fail-closed",async()=>{
  const adminUrl=new URL(process.env.DATABASE_ADMIN_URL!);
  assert.match(adminUrl.pathname,/^\/sw_test_[a-f0-9]{32}$/);
  assert.equal(adminUrl.hostname,"127.0.0.1");
  const address=(key:string)=>{
    const u=new URL(process.env[key]!);assert.equal(u.host,adminUrl.host);assert.equal(u.pathname,adminUrl.pathname);return u.href;
  };
  const admin=new Client({connectionString:adminUrl.href});
  const gate=new Pool({connectionString:address("SYSWORK_PERIMETER_DB_URL"),max:12});
  const monitor=new Client({connectionString:address("SYSWORK_PERIMETER_MONITOR_DB_URL")});
  const urls=[process.env.PERIMETER_API1!,process.env.PERIMETER_API2!];
  const observe=process.env.PERIMETER_API_OBSERVE!;
  for(const u of [...urls,observe])assert.equal(new URL(u).hostname,"127.0.0.1");
  const key=Buffer.from(readFileSync(process.env.SYSWORK_PERIMETER_KEY_FILE!,"utf8"),"hex");
  const deployment=process.env.SYSWORK_PERIMETER_DEPLOYMENT_ID!;
  const slot=(scope:string,v:string)=>admissionSlot(key,deployment,scope,v);
  const seed=(kind:string,slot:number,credit:number)=>admin.query(`insert into perimeter_slots(kind,slot,credit,touched) values($1,$2,$3,floor(extract(epoch from clock_timestamp())*1000)::bigint+60000)
    on conflict(kind,slot) do update set credit=excluded.credit,touched=excluded.touched`,[kind,slot,credit]);
  const take=async(stage:string,kind:string,first:number,second:number)=>(await gate.query("select perimeter_admit($1,$2,$3,$4) retry",[stage,kind,first,second])).rows[0].retry;
  const send=(url:string,path:string,method="GET",body?:string,extra:Record<string,string>={})=>fetch(url+path,{method,headers:{"x-syswork-request":"1","content-type":"application/json",...extra},body});
  const expected=async(r:Response,status:number,code:string)=>{assert.equal(r.status,status);assert.equal((await r.json()).code,code);assert.ok(r.headers.get("x-request-id"));};
  await admin.connect();await monitor.connect();
  try{
    for(const c of [gate,monitor]){
      await assert.rejects(c.query("select * from perimeter_slots"),{code:"42501"});
      await assert.rejects(c.query("select password from accounts"),{code:"42501"});
      await assert.rejects(c.query("select perimeter_take('global',0)"),{code:"42501"});
    }
    await assert.rejects(gate.query("select * from perimeter_snapshot()"),{code:"42501"});
    await assert.rejects(monitor.query("select perimeter_admit('edge','read',0,0)"),{code:"42501"});
    await assert.rejects(take("edge","read",65536,0),{code:"22023"});
    await assert.rejects(take("edge","read",0,64),{code:"22023"});
    const synthetic=(slot("network","192.0.2.5")+1)%65536;
    await seed("ip_heavy",synthetic,30000);
    const results=await Promise.all(Array.from({length:40},()=>take("edge","heavy",synthetic,0)));
    assert.equal(results.filter(n=>n===0).length,30);assert.ok(results.filter(n=>n>0).length===10);
    await seed("tenant_all",44000,1000);
    assert.equal(await take("actor","read",40000,44000),0);
    assert.ok(await take("actor","read",40001,44000)>0);
    // Payload validation before controller and before full body parsing.
    await expected(await send(urls[0],"login","POST",JSON.stringify({stuff:"x".repeat(17000)})),413,"CORPO_LIMITE");
    await expected(await send(urls[0],"login","POST","{}",{"content-encoding":"gzip"}),415,"CODIFICACAO");
    await expected(await send(urls[0],"login","POST","{"),400,"CORPO_INVALIDO");
    const streamed=await new Promise<{status:number;code:string}>((resolve,reject)=>{
      const req=request(urls[0]+"login",{method:"POST",headers:{"x-syswork-request":"1","content-type":"application/json","transfer-encoding":"chunked"}},res=>{
        let data="";res.on("data",c=>data+=c);res.on("end",()=>{try{resolve({status:res.statusCode!,code:JSON.parse(data).code})}catch(e){reject(e)}});
      });req.on("error",reject);req.write('{"value":"');req.write("x".repeat(17000));req.end('"}');
    });
    assert.deepEqual(streamed,{status:413,code:"CORPO_LIMITE"});
    const ip=slot("network","127.0.0.1");
    await seed("ip_auth",ip,0);
    for(let i=0;i<2;i++){
      const r=await send(urls[i],"login","POST","{}",{"x-forwarded-for":"192.0.2."+(i+1)});
      assert.ok(Number(r.headers.get("retry-after"))>0);await expected(r,429,"PERIMETRO_LIMITE");
    }
    assert.equal((await send(observe,"login","POST","{}")).status,422); // observe counts but does not enforce distributed quota
    await seed("ip_auth",ip,40000);
    async function fixture(exclude=-1){
      let tenant=randomUUID(),actor=randomUUID();
      while(slot("actor",tenant+"/"+actor)===exclude){tenant=randomUUID();actor=randomUUID()}
      const branch=randomUUID(),email=actor+"@example.invalid";
      await admin.query("insert into organizations(id,name,slug) values($1,'Synthetic perimeter',$2)",[tenant,"perim-"+tenant]);
      await admin.query("insert into branches(id,tenant,name) values($1,$2,'Synthetic')",[branch,tenant]);
      await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Synthetic perimeter',password from accounts where email='admin@aurora.example'",[actor,email]);
      await admin.query("insert into memberships(tenant,branch,actor,role) values($1,$2,$3,'admin')",[tenant,branch,actor]);
      const r=await send(urls[0],"login","POST",JSON.stringify({email,password:process.env.DEMO_PASSWORD}));
      assert.equal(r.status,201);const cookie=r.headers.get("set-cookie")?.split(";")[0];assert.ok(cookie);await r.json();
      return {tenant,actor,cookie};
    }
    const a=await fixture(),b=await fixture(slot("actor",a.tenant+"/"+a.actor));
    assert.equal((await send(urls[0],"me","GET",undefined,{cookie:a.cookie})).status,200);
    const aSlot=slot("actor",a.tenant+"/"+a.actor),bSlot=slot("actor",b.tenant+"/"+b.actor);
    assert.notEqual(aSlot,bSlot);
    await seed("actor_all",aSlot,0);
    for(const u of urls)await expected(await send(u,"me","GET",undefined,{cookie:a.cookie}),429,"PERIMETRO_LIMITE");
    assert.equal((await send(urls[1],"me","GET",undefined,{cookie:b.cookie})).status,200);
    // Denying the database entrypoint after startup simulates a failed quota store.
    await admin.query("revoke execute on function perimeter_admit(text,text,int,int) from syswork_perimeter");
    try{for(const u of urls)await expected(await send(u,"health"),503,"PERIMETRO_INDISPONIVEL");
      assert.equal((await send(observe,"health")).status,200)}
    finally{await admin.query("grant execute on function perimeter_admit(text,text,int,int) to syswork_perimeter")}
    assert.equal((await send(urls[0],"health")).status,200);
    const rows=(await monitor.query("select * from perimeter_snapshot()")).rows;
    assert.equal(rows.length,10);assert.equal(rows.some(r=>"slot" in r||"actor" in r||"ip" in r),false);
    assert.ok(Number(rows.find(r=>r.kind==="ip_auth").rejected)>=2);
    const proc=spawnSync(process.execPath,["--import","tsx","scripts/security-perimeter-monitor.ts","snapshot"],{encoding:"utf8",timeout:10000,
      env:{NODE_ENV:"test",PATH:process.env.PATH,SYSWORK_DB_ISOLATION:"1",SYSWORK_DB_NAME:process.env.SYSWORK_DB_NAME,SYSWORK_DB_SCHEMA:"public",
        SYSWORK_PERIMETER_MONITOR_DB_URL:process.env.SYSWORK_PERIMETER_MONITOR_DB_URL,SYSWORK_PERIMETER_DEPLOYMENT_ID:deployment}});
    assert.equal(proc.status,0,proc.stderr);
    validateSnapshot(JSON.parse(proc.stdout),{deployment,database:process.env.SYSWORK_DB_NAME!});
  }finally{await gate.end();await monitor.end();await admin.end()}
});
