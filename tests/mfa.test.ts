import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { TOTP } from "otpauth";

test("MFA: enrollment, scope, replay, recovery, web/native and session rotation",async()=>{
  const db=new Client({connectionString:process.env.DATABASE_ADMIN_URL});
  assert.match(new URL(process.env.DATABASE_ADMIN_URL!).pathname,/^\/sw_test_[a-f0-9]{32}$/);
  const runtime=new Client({connectionString:process.env.DATABASE_URL});
  const email="mfa-"+randomUUID()+"@test.example", password=process.env.DEMO_PASSWORD!;
  const actor=randomUUID();
  const request=(path:string,body?:object,credential="",native=false) => fetch(process.env.API_URL!+path,{
    method:body===undefined?"GET":"POST",
    headers:{"x-syswork-request":"1","content-type":"application/json",
      ...(native?{"x-syswork-native":"1",...(credential?{authorization:"Bearer "+credential}:{})}:{cookie:credential})},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const cookie=(res:Response)=>res.headers.get("set-cookie")?.split(";")[0]||"";
  const login=(factor?:string,pw=password,native=false)=>request("login",{email,password:pw,...(factor?{factor}:{})},"",native);
  const reason=async(res:Response,status:number,code?:string)=>{
    assert.equal(res.status,status);
    if(code)assert.equal((await res.json()).code,code);
    if(status!==201)assert.equal(res.headers.has("set-cookie"),false);
  };
  await db.connect();await runtime.connect();
  try{
    await db.query("insert into accounts(id,email,name,password) select $1,$2,'Teste MFA',password from accounts where email='admin@aurora.example'",[actor,email]);
    const members=(await db.query("insert into memberships(actor,tenant,branch,role) select $1,m.tenant,m.branch,'admin' from memberships m join accounts a on a.id=m.actor where a.email in ('admin@aurora.example','admin@horizonte.example') returning id",[actor])).rows;
    assert.ok(members.length>=2);
    const first=await login(),second=await login();
    assert.equal(first.status,201);assert.equal(second.status,201);
    const c1=cookie(first),c2=cookie(second);assert.ok(c1&&c2);
    assert.deepEqual(await (await request("identity/mfa",undefined,c1)).json(),{enabled:false,configured:true});
    await reason(await request("identity/mfa/enroll",{password:"invalid"},c1),403);
    const enroll=await request("identity/mfa/enroll",{password},c1);
    assert.equal(enroll.status,201);
    assert.match(enroll.headers.get("cache-control")||"",/no-store/);
    const setup=await enroll.json() as {version:string;secret:string;recoveryCodes:string[]};
    assert.equal(setup.recoveryCodes.length,8);
    assert.equal(new Set(setup.recoveryCodes).size,8);
    const stored=(await db.query("select secret_box,recovery_digests from account_mfa where actor=$1",[actor])).rows[0];
    assert.notEqual(stored.secret_box,setup.secret);
    for(const code of setup.recoveryCodes)assert.ok(!stored.recovery_digests.includes(code));
    await assert.rejects(runtime.query("select * from account_mfa"),(e:any)=>e.code==="42501");
    await assert.rejects(runtime.query("update account_mfa set last_step=-1"),(e:any)=>e.code==="42501");

    const otp=new TOTP({secret:setup.secret,algorithm:"SHA1",digits:6,period:30});
    const current=otp.generate();
    await reason(await request("identity/mfa/confirm",{version:setup.version,code:current},c2),409);
    const now=Date.now();
    const valid=new Set([-1,0,1,2].map(d=>otp.generate({timestamp:now+d*30000})));
    const wrong=Array.from({length:20},(_,i)=>String(i).padStart(6,"0")).find(v=>!valid.has(v))!;
    await reason(await request("identity/mfa/confirm",{version:setup.version,code:wrong},c1),403,"MFA_INVALID");
    const used=otp.generate();
    assert.equal((await request("identity/mfa/confirm",{version:setup.version,code:used},c1)).status,201);
    await reason(await request("me",undefined,c1),401);
    await reason(await request("me",undefined,c2),401);
    await reason(await login(),401,"MFA_REQUIRED");
    await reason(await login(used),401,"MFA_INVALID");
    await reason(await login(wrong),401,"MFA_INVALID");
    // The next time step works on web and can be consumed only once, even concurrently.
    const upcoming=otp.generate({timestamp:Date.now()+30000});
    const same=await Promise.all([login(upcoming),login(upcoming)]);
    assert.deepEqual(same.map(r=>r.status).sort(),[201,401]);
    // Simulate a legacy session left behind by a faulty migration: still rejected.
    const legacyRaw=randomBytes(32).toString("hex"),legacyHash=createHash("sha256").update(legacyRaw).digest("hex");
    await db.query("insert into sessions(token,member,expires_at) values($1,$2,now()+interval '10 minutes')",[legacyHash,members[0].id]);
    await reason(await request("me",undefined,"sw_session="+legacyRaw),401);
    await db.query("delete from sessions where token=$1",[legacyHash]);
    const parallel=await Promise.all([login(setup.recoveryCodes[0]),login(setup.recoveryCodes[0])]);
    assert.deepEqual(parallel.map(r=>r.status).sort(),[201,401]);
    const authenticated=cookie(parallel.find(r=>r.status===201)!);
    assert.deepEqual(await (await request("identity/mfa",undefined,authenticated)).json(),{enabled:true,configured:true});
    await reason(await request("identity/mfa/enroll",{password},authenticated),409);
    const native=await login(setup.recoveryCodes[1],password,true);
    assert.equal(native.status,201);
    assert.equal(native.headers.has("set-cookie"),false);
    const {accessToken}=await native.json();
    const me=await (await request("me",undefined,accessToken,true)).json();
    const other=members.find(m=>m.id!==me.member).id;
    const rotated=await request("switch",{member:other},accessToken,true);
    assert.equal(rotated.status,201);
    const next=(await rotated.json()).accessToken;
    await reason(await request("me",undefined,accessToken,true),401);
    assert.equal((await request("me",undefined,next,true)).status,200);
    const fresh=await db.query("select mfa_verified_at from sessions s join memberships m on m.id=s.member where m.actor=$1",[actor]);
    assert.ok(fresh.rows.every(r=>r.mfa_verified_at));

    // Password recovery must not remove MFA. Existing recovery key workflow
    // also terminates all authenticated sessions.
    const key=await request("activation/key",{password},authenticated);
    assert.equal(key.status,201);
    const token=(await key.json()).token;
    const newPassword=randomUUID()+"Aa1!";
    assert.equal((await request("activation/recover",{token,password:newPassword})).status,201);
    await reason(await request("me",undefined,next,true),401);
    await reason(await login(undefined,newPassword),401,"MFA_REQUIRED");
    await reason(await login(setup.recoveryCodes[1],newPassword),401,"MFA_INVALID");
    assert.equal((await login(setup.recoveryCodes[2],newPassword)).status,201);
  }finally{await runtime.end();await db.end()}
});
