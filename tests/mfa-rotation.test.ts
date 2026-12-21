import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {Client} from "pg";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as wait} from "node:timers/promises";
import net from "node:net";
import {TOTP} from "otpauth";
import {createFactorCrypto,factorKeyVersion} from "../packages/security/mfa-crypto";
import {rotateFactors} from "../packages/security/mfa-rotation";
import {mockTransit} from "./helpers/transit-mock";

const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
test("4A: disposable database rotation, narrow login, pending recovery, rollback safety and strict-mode login",async()=>{
  const adminUrl=new URL(process.env.DATABASE_ADMIN_URL!);
  assert.equal(adminUrl.hostname,"127.0.0.1");
  assert.match(adminUrl.pathname,/^\/sw_test_[a-f0-9]{32}$/);
  const rotatorUrl=new URL(process.env.SYSWORK_MFA_ROTATION_DB_URL!);
  assert.equal(rotatorUrl.host,adminUrl.host);assert.equal(rotatorUrl.pathname,adminUrl.pathname);
  const admin=new Client({connectionString:adminUrl.href}),db=new Client({connectionString:rotatorUrl.href});
  const mock=await mockTransit();
  let api:ReturnType<typeof spawn>|undefined;
  await admin.connect();await db.connect();
  try{
    const a=randomUUID(),v=randomUUID(),pending=randomUUID(),grant=randomUUID(),email="rotate-"+a+"@test.example";
    const secret="B".repeat(32),legacy=createFactorCrypto(process.env);
    const box=await legacy.seal(secret,a,v),pendingBox=await legacy.seal(secret,a,pending);
    const member=randomUUID(),codes=Array.from({length:8},()=>digest(randomUUID()));
    await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Synthetic rotation',password from accounts where email='admin@aurora.example'",[a,email]);
    const membership=(await admin.query("insert into memberships(id,actor,tenant,branch,role) select $1,$2,tenant,branch,'admin' from memberships m join accounts a on a.id=m.actor where a.email='admin@aurora.example' limit 1 returning tenant,branch",[member,a])).rows[0];
    await admin.query("insert into account_mfa(actor,version,secret_box,enabled_at,last_step,recovery_digests) values($1,$2,$3,now(),0,$4)",[a,v,box,codes]);
    await admin.query(`insert into security_approvals(id,tenant,branch,action,resource,payload,snapshot,requested_by,requested_member,request_token,expires_at)
      values($1,$2,$3,'mfa.recover',$4,'{}','{}',$5,$4,$6,now()+interval '10 minutes')`,
      [grant,membership.tenant,membership.branch,member,a,digest(randomUUID())]);
    await admin.query(`insert into security_recovery_grants(actor,approval,digest,password_version,old_factor,expires_at,pending_version,pending_box,recovery_digests)
      values($1,$2,$3,$4,$5,now()+interval '10 minutes',$6,$7,$8)`,[a,grant,digest(randomUUID()),digest(randomUUID()),v,pending,pendingBox,codes]);
    const forbidden=[
      "select recovery_digests from account_mfa","select digest from security_recovery_grants",
      "select password from accounts","select token from sessions","select * from audit",
      "update account_mfa set last_step=0","delete from account_mfa",
      "update security_recovery_grants set pending_version=null",
      "select web_mfa_record(null,null)",
    ];
    for(const sql of forbidden)await assert.rejects(db.query(sql),(e:any)=>e.code==="42501");
    await assert.rejects(db.query("update account_mfa set secret_box=secret_box where actor=$1",[a]),(e:any)=>e.code==="42501");
    const crypto=createFactorCrypto({...mock.env,SYSWORK_MFA_KEY:process.env.SYSWORK_MFA_KEY,SYSWORK_MFA_CRYPTO_MODE:"transit-transition"});
    const cli=async(mode:string,extra:Record<string,string>={})=>{
      const p=spawn(process.execPath,["--import","tsx","scripts/security-mfa-rotate.ts",mode],{env:{
        ...process.env,...mock.env,SYSWORK_MFA_KEY:process.env.SYSWORK_MFA_KEY,SYSWORK_MFA_CRYPTO_MODE:"transit-transition",
        DATABASE_ADMIN_URL:"",DATABASE_URL:"",SYSWORK_MFA_ROTATION_MIN_VERSION:"1",SYSWORK_MFA_ROTATE_CONFIRM:"",
        ...extra,
      },stdio:["ignore","pipe","pipe"]});
      let out="",err="";p.stdout.on("data",b=>out+=b);p.stderr.on("data",b=>err+=b);
      const [status]=await once(p,"close");
      assert.ok(!out.includes(secret)&&!out.includes(box)&&!err.includes(secret)&&!err.includes(box));
      return {status,out};
    };
    assert.equal((await cli("apply")).status,1); // explicit acknowledgement required
    assert.equal((await cli("plan",{SYSWORK_DB_NAME:"wrong"})).status,1);
    const inventory=await cli("plan");assert.equal(inventory.status,1);
    assert.ok(JSON.parse(inventory.out).belowMinimum>=2);
    const plan=await rotateFactors(db,crypto,"plan",1);assert.equal(plan.ready,false);assert.ok(plan.belowMinimum>=2);
    const corrupt=await legacy.seal(secret,a,randomUUID());
    await admin.query("update account_mfa set secret_box=$2 where actor=$1",[a,corrupt]);
    const failed=await rotateFactors(db,crypto,"apply",1);
    assert.equal(failed.ready,false);assert.equal(failed.unreadable,1);
    assert.equal((await db.query("select secret_box from account_mfa where actor=$1",[a])).rows[0].secret_box,corrupt);
    await admin.query("update account_mfa set secret_box=$2 where actor=$1",[a,box]);
    const migrated=await rotateFactors(db,crypto,"apply",1);assert.equal(migrated.ready,true);assert.ok(migrated.updated>=1);
    const strict=createFactorCrypto(mock.env);
    const verified=await rotateFactors(db,strict,"verify",1);assert.equal(verified.ready,true);
    const verifiedCli=await cli("verify",{SYSWORK_MFA_CRYPTO_MODE:"transit",SYSWORK_MFA_KEY:""});
    assert.equal(verifiedCli.status,0);assert.equal(JSON.parse(verifiedCli.out).ready,true);
    const before=(await admin.query("select version,last_step,recovery_digests,enabled_at from account_mfa where actor=$1",[a])).rows[0];
    assert.equal(before.version,v);assert.equal(String(before.last_step),"0");assert.deepEqual(before.recovery_digests,codes);
    mock.rotate();
    // Concurrent mutation between read and CAS: a new ciphertext wins.
    const current=(await db.query("select secret_box from account_mfa where actor=$1",[a])).rows[0].secret_box;
    const other=await strict.seal(secret,a,v);
    let replaced=false;
    const racing={...strict,rewrap:async(b:string,actor:string,version:string,target:number)=>{
      const next=await strict.rewrap(b,actor,version,target);
      if(actor===a&&!replaced){replaced=true;await admin.query("update account_mfa set secret_box=$2 where actor=$1",[a,other])}
      return next;
    }};
    const raced=await rotateFactors(db,racing,"apply",2);
    assert.equal(raced.ready,false);assert.equal(raced.conflicts,1);
    assert.notEqual(current,other);assert.equal((await db.query("select secret_box from account_mfa where actor=$1",[a])).rows[0].secret_box,other);
    assert.equal((await rotateFactors(db,strict,"apply",2)).ready,true);
    assert.equal((await rotateFactors(db,strict,"verify",2)).ready,true);
    const final=await admin.query("select version,last_step,recovery_digests,enabled_at from account_mfa where actor=$1",[a]);
    assert.deepEqual(final.rows[0],before);
    const p=(await db.query("select pending_version,pending_box from security_recovery_grants where actor=$1",[a])).rows[0];
    assert.equal(p.pending_version,pending);assert.equal(factorKeyVersion(p.pending_box),2);
    assert.equal(await strict.open(p.pending_box,a,pending),secret);
    // A real API process uses only Transit after the simulated cutover.
    const server=net.createServer();server.listen(0,"127.0.0.1");await once(server,"listening");
    const port=(server.address() as net.AddressInfo).port;await new Promise<void>(resolve=>server.close(()=>resolve()));
    api=spawn(process.execPath,["--import","tsx","apps/api/src/main.ts"],{env:{
      ...process.env,...mock.env,API_PORT:String(port),SYSWORK_MANAGED_ENV:"1",SYSWORK_DB_ISOLATION:"1",
      SYSWORK_MFA_ROTATION_DB_URL:"",DATABASE_URL:"",DATABASE_ADMIN_URL:"",APP_DB_PASSWORD:"",POSTGRES_PASSWORD:"",
    },stdio:"ignore"});
    const base="http://127.0.0.1:"+port+"/api/v1/";
    let healthy=false;
    for(let i=0;i<100;i++){
      try{if((await fetch(base+"health")).ok){healthy=true;break}}catch{}
      if(api.exitCode!==null)break;
      await wait(100);
    }
    assert.ok(healthy,"strict Transit API failed to start");
    const login=(code?:string)=>fetch(base+"login",{method:"POST",headers:{"content-type":"application/json","x-syswork-request":"1","x-forwarded-for":"198.51.100.200"},
      body:JSON.stringify({email,password:process.env.DEMO_PASSWORD,...(code?{factor:code}:{})})});
    assert.equal((await login()).status,401);
    mock.fault("unavailable");
    const otp=new TOTP({secret}),code=otp.generate();
    const denied=await login(code);assert.equal(denied.status,503);assert.equal(denied.headers.has("set-cookie"),false);
    assert.equal((await denied.json()).code,"MFA_CONFIG");
    mock.fault(null);
    const valid=otp.generate();
    const ok=await login(valid);assert.equal(ok.status,201);
    const replay=await login(valid);assert.equal(replay.status,401);
  }finally{
    if(api&&api.exitCode===null){api.kill("SIGTERM");await once(api,"exit")}
    await db.end();await admin.end();await mock.close();
  }
});
