import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes,createHash,generateKeyPairSync} from "node:crypto";
import {TOTP} from "otpauth";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {Client} from "pg";
import {newFactor,sealFactor,newRecoveryCodes} from "../apps/api/src/mfa";

const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
test("2C: scoped dual authorization, fresh factor, financial state, assisted MFA recovery and audit seals",async()=>{
 const adminURL=new URL(process.env.DATABASE_ADMIN_URL!);
 assert.match(adminURL.pathname,/^\/sw_test_[a-f0-9]{32}$/);
 assert.equal(adminURL.hostname,"127.0.0.1");
 const db=new Client({connectionString:adminURL.href}),runtime=new Client({connectionString:process.env.DATABASE_URL});
 await db.connect();await runtime.connect();
 const tenant=randomUUID(),branch=randomUUID(),otherBranch=randomUUID(),password=process.env.DEMO_PASSWORD!;
 const url=process.env.CRITICAL_API_URL!;
 assert.ok(url);
 const request=(path:string,body?:object,cookie="",approval?:string)=>fetch(url+path,{
  method:body===undefined?"GET":"POST",headers:{"x-syswork-request":"1","content-type":"application/json","x-forwarded-for":"198.51.100.39",cookie,...(approval?{"x-syswork-approval":approval}:{})},
  body:body===undefined?undefined:JSON.stringify(body),
 });
 const expectStatus=async(r:Response,status:number,code?:string)=>{
  const data=await r.json();assert.equal(r.status,status,JSON.stringify({code:data.code,message:data.message}).slice(0,250));
  if(code)assert.equal(data.code,code);return data;
 };
 const ok=async(r:Response)=>expectStatus(r,201);
 async function actor(role:string,location=branch){
  const id=randomUUID(),member=randomUUID(),email="sec-"+id+"@example.invalid",version=randomUUID(),secret=newFactor(),codes=newRecoveryCodes();
  await db.query("insert into accounts(id,email,name,password) select $1,$2,$3,password from accounts where email='admin@aurora.example'",[id,email,"Synthetic "+role]);
  await db.query("insert into memberships(id,tenant,branch,actor,role) values($1,$2,$3,$4,$5)",[member,tenant,location,id,role]);
  await db.query("insert into account_mfa(actor,version,secret_box,enabled_at,last_step,recovery_digests) values($1,$2,$3,now(),0,$4)",[id,version,await sealFactor(secret,id,version),codes.map(digest)]);
  const login=await request("login",{email,password,factor:codes[0]});assert.equal(login.status,201);
  const cookie=login.headers.get("set-cookie")?.split(";")[0]||"";assert.ok(cookie);
  return {id,member,email,version,secret,codes,cookie};
 }
 type User=Awaited<ReturnType<typeof actor>>;
 // The oldest accepted TOTP (-1) must not cross a 30 s boundary while
 // bcrypt and the real SQL transaction verify it. Wait only in the fixture;
 // never relax the actual replay/clock-window enforcement.
 const proof=async(a:User,offset:number)=>{
  const remaining=30000-Date.now()%30000;
  if(offset===-1&&remaining<5000)await wait(remaining+100);
  return {password,code:new TOTP({secret:a.secret}).generate({timestamp:(Math.floor(Date.now()/30000)+offset)*30000})};
 };
 const open=async(a:User,action:string,resource:string,payload:object,offset:number)=>ok(await request("identity/security/approvals",{action,resource,payload,...await proof(a,offset)},a.cookie));
 const review=async(a:User,id:string,offset:number,approved=true)=>request("identity/security/approvals/"+id+"/review",{approved,...await proof(a,offset)},a.cookie);
 try{
  await db.query("insert into organizations(id,name,slug,segment) values($1,'Isolated 2C',$2,'transportadora')",[tenant,"sec-"+tenant]);
  await db.query("insert into branches(id,tenant,name) values($1,$2,'Principal'),($3,$2,'Other')",[branch,tenant,otherBranch]);
  const a=await actor("admin"),b=await actor("admin"),target=await actor("admin"),outsider=await actor("admin",otherBranch);
  const maker=await actor("admin"),checker=await actor("admin"),manager=await actor("gestor_frota"),finance=await actor("financeiro");
  const invite={email:"invite-"+randomUUID()+"@example.invalid",role:"motorista"};
  const required=await expectStatus(await request("invitations",invite,a.cookie),403,"CRITICAL_APPROVAL_REQUIRED");
  assert.equal(required.detail.action,"team.invite");assert.equal(required.detail.resource,branch);
  await expectStatus(await request("identity/security/approvals",{action:"team.invite",resource:branch,payload:invite,password:"wrong",code:(await proof(a,-1)).code},a.cookie),403,"STEP_UP_INVALID");
  const firstProof=await proof(a,-1);
  const id=(await ok(await request("identity/security/approvals",{action:"team.invite",resource:branch,payload:invite,...firstProof},a.cookie))).id;
  // Same TOTP is consumed even if another request ID is used.
  await expectStatus(await request("identity/security/approvals",{action:"team.invite",resource:branch,payload:invite,...firstProof},a.cookie),403,"STEP_UP_INVALID");
  await expectStatus(await review(a,id,0),403,"APPROVAL_INVALID");
  await expectStatus(await review(outsider,id,-1),403,"APPROVAL_INVALID");
  assert.equal((await (await request("identity/security",undefined,outsider.cookie)).json()).approvals.length,0);
  await ok(await review(b,id,-1));
  await expectStatus(await request("invitations",{...invite,role:"admin"},a.cookie,id),403,"APPROVAL_INVALID");
  await expectStatus(await request("invitations",invite,b.cookie,id),403,"APPROVAL_INVALID");
  await ok(await request("invitations",invite,a.cookie,id));
  await expectStatus(await request("invitations",invite,a.cookie,id),403,"APPROVAL_INVALID");
  assert.equal((await db.query("select count(*)::int n from invitations where email=$1",[invite.email])).rows[0].n,1);
  // Invalidate approval by revoking the independent reviewer before execution.
  const revoke=(await open(a,"team.revoke",target.member,{},0)).id;
  await ok(await review(b,revoke,0));
  await db.query("update memberships set active=false where id=$1",[b.member]);
  await expectStatus(await request("members/"+target.member+"/revoke",{},a.cookie,revoke),403,"APPROVAL_INVALID");
  await db.query("update memberships set active=true where id=$1",[b.member]);
  // Real financial decision: an exact server-derived snapshot, no author self-approval.
  const tire=randomUUID(),movement=randomUUID(),ownMovement=randomUUID();
  await db.query("begin");
  await db.query("insert into tires(id,tenant,branch,fire_number,model,size) select $1,$2,$3,'SEC-2C',m.id,s.id from tire_models m cross join tire_sizes s limit 1",[tire,tenant,branch]);
  await db.query("insert into tire_lives(tenant,tire,life) values($1,$2,0)",[tenant,tire]);
  await db.query("insert into tire_movements(id,tenant,branch,tire,type,life,cost_cents,actor) values($1,$2,$3,$4,'cadastro',0,85000,$5),($6,$2,$3,$4,'conserto',0,1000,$7)",[movement,tenant,branch,tire,target.id,ownMovement,manager.id]);
  await db.query("commit");
  const decision={mutationId:randomUUID(),decision:"aprovado",note:"Conciliação sintética"};
  await expectStatus(await request("identity/security/approvals",{action:"cost.decision",resource:ownMovement,payload:decision,...await proof(manager,-1)},manager.cookie),403,"AUTOAPROVACAO");
  // A separate financial supervisor created the record in the synthetic test;
  // neither of the two approvers may be that original actor.
  const path="frota/costs/"+movement+"/decision";
  await expectStatus(await request(path,decision,manager.cookie),403,"CRITICAL_APPROVAL_REQUIRED");
  const cost=(await open(manager,"cost.decision",movement,decision,-1)).id;
  await ok(await review(finance,cost,-1));
  await expectStatus(await request(path,{...decision,note:"Alterado"},manager.cookie,cost),403,"APPROVAL_INVALID");
  await ok(await request(path,decision,manager.cookie,cost));
  assert.equal((await db.query("select approved from fleet_life_totals where tire=$1",[tire])).rows[0].approved,85000);
  // Reversal also requires a distinct, bound approval and does not change
  // the original ledger entry.
  const reversal={mutationId:randomUUID(),reason:"Estorno sintético aprovado"};
  const reversePath="frota/costs/"+movement+"/reversal";
  await expectStatus(await request(reversePath,reversal,manager.cookie),403,"CRITICAL_APPROVAL_REQUIRED");
  const reverseId=(await open(manager,"cost.reverse",movement,reversal,0)).id;
  await ok(await review(finance,reverseId,0));
  await ok(await request(reversePath,reversal,manager.cookie,reverseId));
  assert.equal((await db.query("select approved from fleet_life_totals where tire=$1",[tire])).rows[0].approved,0);

  // Stock reversal is gated as well, with the original author excluded.
  const depot=randomUUID(),item=randomUUID(),entry=randomUUID();
  await db.query("insert into depots(id,tenant,branch,author,name) values($1,$2,$3,$4,'Synthetic outpost')",[depot,tenant,branch,target.id]);
  await db.query("insert into materials(id,tenant,branch,author,name,category,minimum) values($1,$2,$3,$4,'Synthetic material','peca',0)",[item,tenant,branch,target.id]);
  await db.query("insert into stock_entries(id,tenant,branch,author,item,depot,kind,qty,held,cents) values($1,$2,$3,$4,$5,$6,'in',5,0,200)",[entry,tenant,branch,target.id,item,depot]);
  const stock={entry,mutationId:randomUUID(),reason:"Estorno sintético de entrada"};
  await expectStatus(await request("frota/supplies/reversals",stock,a.cookie),403,"CRITICAL_APPROVAL_REQUIRED");
  const stockId=(await open(a,"supply.reverse",entry,stock,1)).id;
  await ok(await review(b,stockId,1));
  await ok(await request("frota/supplies/reversals",stock,a.cookie,stockId));
  assert.equal((await db.query("select count(*)::int n from stock_reversals where original=$1",[entry])).rows[0].n,1);

  // Assisted recovery never removes the old factor until a new one is proven.
  const extra=randomUUID();
  await db.query("insert into memberships(id,tenant,branch,actor,role) values($1,$2,$3,$4,'admin')",[extra,tenant,otherBranch,target.id]);
  const evidence={caseReference:"CASE-TEST-2026",noticeReceipt:"NOTICE-TEST-2026"};
  await expectStatus(await request("identity/security/approvals",{action:"mfa.recover",resource:target.member,payload:evidence,...await proof(maker,-1)},maker.cookie),404,"RECOVERY_INELIGIBLE");
  await db.query("delete from memberships where id=$1",[extra]);
  const rec=(await open(maker,"mfa.recover",target.member,evidence,-1)).id;
  await expectStatus(await review(target,rec,-1),403,"APPROVAL_INVALID");
  await ok(await review(checker,rec,-1));
  const key=(await ok(await request("identity/security/recovery/issue",{approval:rec,resource:target.member,payload:evidence,...await proof(maker,0)},maker.cookie))).token;
  assert.match(key,/^[a-f0-9]{64}$/);
  await db.query("insert into account_passkeys(credential_id,actor,public_key,counter,label) values($1,$2,$3,2,'Synthetic')",[randomBytes(32).toString("base64url"),target.id,randomBytes(64)]);
  assert.equal((await request("me",undefined,target.cookie)).status,200);
  const input={email:target.email,password,token:key};
  await expectStatus(await request("identity/security/recovery/begin",{...input,password:"wrong"}),403,"RECOVERY_INVALID");
  const setup=await ok(await request("identity/security/recovery/begin",input));
  assert.equal(setup.recoveryCodes.length,8);
  assert.equal((await db.query("select version from account_mfa where actor=$1",[target.id])).rows[0].version,target.version);
  const nextCode=new TOTP({secret:setup.secret}).generate();
  const bad=nextCode==="000000"?"111111":"000000";
  await expectStatus(await request("identity/security/recovery/confirm",{...input,version:setup.version,code:bad}),403,"RECOVERY_INVALID");
  await ok(await request("identity/security/recovery/confirm",{...input,version:setup.version,code:nextCode}));
  await expectStatus(await request("me",undefined,target.cookie),401);
  await expectStatus(await request("login",{email:target.email,password,factor:target.codes[1]}),401,"MFA_INVALID");
  await ok(await request("login",{email:target.email,password,factor:setup.recoveryCodes[0]}));
  await expectStatus(await request("identity/security/recovery/begin",input),403,"RECOVERY_INVALID");
  assert.equal((await db.query("select count(*)::int n from account_passkeys where actor=$1",[target.id])).rows[0].n,0);

  // Runtime cannot forge session rows or alter the separately readable seals.
  for(const sql of ["update sessions set expires_at=now()","select * from audit_seals","select * from security_approvals","select * from security_recovery_grants","select * from security_audit_verify()"])
   await assert.rejects(runtime.query(sql),(e:any)=>e.code==="42501");
  const status=await (await request("identity/security",undefined,a.cookie)).json();
  assert.ok(status.alerts.some((r:any)=>r.kind==="stepup.denied"&&Number(r.occurrences)>=2));
  assert.ok(status.alerts.some((r:any)=>r.kind==="recovery.completed"));
  const tomb=randomUUID();
  await db.query("insert into audit(id,tenant,branch,actor,action,correlation) values($1,$2,$3,$4,'synthetic.tombstone',$1)",[tomb,tenant,branch,a.id]);
  await db.query("delete from audit where id=$1",[tomb]);
  assert.equal((await db.query("select count(*)::int n from audit_seals where event_id=$1",[tomb])).rows[0].n,2);
  const verify=async()=>{const r=await db.query("select * from security_audit_verify()");assert.ok(r.rowCount);return r.rows};
  assert.ok((await verify()).every(r=>Number(r.issues)===0));
  await db.query("begin");
  try{
   await db.query("update audit_seals set row_hash=repeat('1',64) where tenant=$1 and seq=1",[tenant]);
   assert.ok((await verify()).some(r=>r.tenant===tenant&&Number(r.issues)>0));
  } finally{await db.query("rollback")}
  await db.query("begin");
  try{
   await db.query("set local role syswork_audit_reader");
   assert.ok((await verify()).every(r=>Number(r.issues)===0));
   await assert.rejects(db.query("select * from audit"),(e:any)=>e.code==="42501");
  }finally{await db.query("rollback")}
  // A new independent and unprivileged login verifies a real external prefix.
  const reader="sw_audit_"+randomUUID().replaceAll("-","");
  const readerPassword=randomBytes(32).toString("hex");
  const temp=mkdtempSync(join(tmpdir(),"sw-audit-checkpoint-"));
  try{
   await db.query("create role "+reader+" login noinherit password '"+readerPassword+"'");
   await db.query("grant syswork_audit_reader to "+reader);
   const readerUrl=new URL(adminURL);
   readerUrl.username=reader;readerUrl.password=readerPassword;
   const check=(file?:string,extra:Record<string,string>={})=>spawnSync(process.execPath,["--import","tsx","scripts/security-audit-check.ts",...(file?[file]:[])],
    {env:{...process.env,SYSWORK_AUDIT_READER_URL:readerUrl.href,...extra},encoding:"utf8",timeout:15000});
   const initial=check();assert.equal(initial.status,0,initial.stderr);
   const checkpoint=JSON.parse(initial.stdout),file=join(temp,"checkpoint.json");
   assert.ok(checkpoint.scopes.some((r:any)=>r.tenant===tenant));
   writeFileSync(file,initial.stdout,{mode:0o600});
   const same=check(file);assert.equal(same.status,0,same.stderr);
   const scope=checkpoint.scopes.find((r:any)=>r.tenant===tenant&&r.branch===branch);
   assert.ok(scope);
   await db.query("insert into audit(tenant,branch,actor,action,correlation) values($1,$2,$3,'synthetic.checkpoint',$4)",[tenant,branch,a.id,randomUUID()]);
   const next=check(file);assert.equal(next.status,0,next.stderr);
   assert.ok(BigInt(JSON.parse(next.stdout).scopes.find((r:any)=>r.tenant===tenant&&r.branch===branch).seq)>BigInt(scope.seq));
   scope.head=scope.head==="1".repeat(64)?"2".repeat(64):"1".repeat(64);
   writeFileSync(file,JSON.stringify(checkpoint),{mode:0o600});
   assert.equal(check(file).status,1);
   const keys=generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
   const privatePath=join(temp,"sign.pem"),publicPath=join(temp,"verify.pem");
   writeFileSync(privatePath,keys.privateKey,{mode:0o600});writeFileSync(publicPath,keys.publicKey,{mode:0o600});
   const signing={SYSWORK_AUDIT_DEPLOYMENT_ID:"synthetic-phase3",SYSWORK_AUDIT_SIGNING_KEY_FILE:privatePath,SYSWORK_AUDIT_PUBLIC_KEY_FILE:publicPath};
   assert.equal(check(file,signing).status,1); // unsigned predecessor refused
   const signed=check(undefined,signing);assert.equal(signed.status,0,signed.stderr);
   writeFileSync(file,signed.stdout,{mode:0o600});
   const nextSigned=check(file,signing);assert.equal(nextSigned.status,0,nextSigned.stderr);
   const tampered=JSON.parse(signed.stdout);tampered.checkpoint.scopes[0].head="b".repeat(64);
   writeFileSync(file,JSON.stringify(tampered),{mode:0o600});
   assert.equal(check(file,signing).status,1);
  }finally{
   await db.query("drop role if exists "+reader);
   rmSync(temp,{recursive:true,force:true});
  }
 }finally{
  await db.query("rollback").catch(()=>{});await runtime.end();await db.end();
 }
});
