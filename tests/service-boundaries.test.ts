import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash,randomBytes} from "node:crypto";
import {Client} from "pg";
import {serviceRoles,type Service} from "../packages/db/connection";

test("3: five independent roles reject privileged operations; business scope requires a live session",async()=>{
  const adminURL=new URL(process.env.DATABASE_ADMIN_URL!);
  assert.match(adminURL.pathname,/^\/sw_test_[a-f0-9]{32}$/);
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(adminURL.hostname));
  const admin=new Client({connectionString:adminURL.href});
  const clients=new Map<Service,Client>();
  await admin.connect();
  try{
    for(const [service,role] of Object.entries(serviceRoles)){
      const address=new URL(process.env["SYSWORK_"+service.toUpperCase()+"_DB_URL"]!);
      assert.equal(address.host,adminURL.host);
      assert.equal(address.pathname,adminURL.pathname);
      const c=new Client({connectionString:address.href});
      await c.connect();clients.set(service as Service,c);
      assert.deepEqual((await c.query("select current_user role,session_user login")).rows[0],{role,login:role});
      for(const query of ["select token from sessions limit 1","select password from accounts limit 1","select secret_box from account_mfa limit 1","update audit_seals set seal_hash=seal_hash where false"])
        await assert.rejects(c.query(query),{code:"42501"});
    }
    const op=clients.get("operation")!,identity=clients.get("identity")!,consoleDb=clients.get("console")!,worker=clients.get("worker")!,lead=clients.get("lead")!;
    for(const query of [
      "select * from security_session_issue(null,'',false,'',false)",
      "select * from console_start(null,'','','','')","select retention_tick()",
      "update memberships set active=false where false","select * from web_login_record('none')",
    ])await assert.rejects(op.query(query),{code:"42501"});
    for(const c of [identity,consoleDb,worker,lead])
      await assert.rejects(c.query("update orders set opened_at=now() where false"),{code:"42501"});
    for(const c of [consoleDb,worker,lead])
      await assert.rejects(c.query("select * from security_session_issue(null,'',false,'',false)"),{code:"42501"});
    await assert.rejects(lead.query("select email from demo_requests limit 1"),{code:"42501"});
    await assert.rejects(op.query("select service_actor_role(null,null,false)"),{code:"42501"});

    async function fixture(){
      const tenant=randomUUID(),branch=randomUUID(),actor=randomUUID(),customer=randomUUID(),email=actor+"@example.invalid";
      await admin.query("insert into organizations(id,name,slug) values($1,'Synthetic',$2)",[tenant,"svc-"+tenant]);
      await admin.query("insert into branches(id,tenant,name) values($1,$2,'Synthetic')",[branch,tenant]);
      await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Synthetic',password from accounts where email='admin@aurora.example'",[actor,email]);
      await admin.query("insert into memberships(tenant,branch,actor,role) values($1,$2,$3,'admin')",[tenant,branch,actor]);
      await admin.query("insert into customers(id,tenant,branch,name) values($1,$2,$3,'Synthetic')",[customer,tenant,branch]);
      return {tenant,branch,actor,customer,email};
    }
    const a=await fixture(),b=await fixture();
    const response=await fetch(process.env.API_URL+"login",{method:"POST",headers:{"x-syswork-request":"1","content-type":"application/json"},
      body:JSON.stringify({email:a.email,password:process.env.DEMO_PASSWORD})});
    assert.equal(response.status,201);
    const token=response.headers.get("set-cookie")?.match(/sw_session=([a-f0-9]{64})/)?.[1];
    assert.ok(token);
    const digest=createHash("sha256").update(token).digest("hex");
    const scope=async(f:typeof a,d:string)=>op.query("select set_config('app.tenant',$1,true),set_config('app.branch',$2,true),set_config('app.actor',$3,true),set_config('app.session',$4,true)",[f.tenant,f.branch,f.actor,d]);
    const visible=async()=>(await op.query("select id from customers where id=any($1::uuid[]) order by id",[[a.customer,b.customer]])).rows.map(r=>r.id);
    await op.query("begin");
    try{
      await scope(a,"");assert.deepEqual(await visible(),[]);
      assert.deepEqual((await op.query("select op_role($1,$2) role,fleet_branch($1,$2) fleet,service_fleet_pair() scope",[a.tenant,a.branch])).rows[0],{role:null,fleet:false,scope:null});
      await scope(a,randomBytes(32).toString("hex"));assert.deepEqual(await visible(),[]);
      await scope(a,digest);assert.deepEqual(await visible(),[a.customer]);
      assert.deepEqual((await op.query("select service_fleet_pair() scope")).rows[0].scope,[a.tenant,a.branch]);
      assert.deepEqual((await op.query("select id from accounts where id=any($1::uuid[])",[[a.actor,b.actor]])).rows.map(r=>r.id),[a.actor]);
      assert.deepEqual((await op.query("select id from organizations where id=any($1::uuid[])",[[a.tenant,b.tenant]])).rows.map(r=>r.id),[a.tenant]);
      await scope(b,digest);assert.deepEqual(await visible(),[]);
      assert.deepEqual((await op.query("select op_role($1,$2) role,fleet_branch($1,$2) fleet",[b.tenant,b.branch])).rows[0],{role:null,fleet:false});
      assert.equal((await op.query("select id from accounts where id=$1",[b.actor])).rowCount,0);
      await scope({...b,actor:a.actor},digest);assert.deepEqual(await visible(),[]);
      assert.equal((await op.query("update customers set name='Should not change' where id=$1",[b.customer])).rowCount,0);
    }finally{await op.query("commit")}
    assert.deepEqual(await visible(),[]); // pooled transaction context reset
    await admin.query("delete from sessions where token=$1",[digest]);
    await op.query("begin");
    try{await scope(a,digest);assert.deepEqual(await visible(),[])}finally{await op.query("rollback")}
  }finally{await Promise.all([...clients.values()].map(c=>c.end()));await admin.end()}
});
