import test from "node:test";
import assert from "node:assert/strict";
import { createHash,generateKeyPairSync,randomBytes,randomUUID,sign } from "node:crypto";
import { encodeCBOR, type CBORType } from "@levischuck/tiny-cbor";
import { TOTP } from "otpauth";
import { Client } from "pg";
import { configuredWebAuthn } from "../apps/api/src/mfa-policy";

const sha=(v:Buffer|string)=>createHash("sha256").update(v).digest();
const b64=(v:Uint8Array)=>Buffer.from(v).toString("base64url");
test("WebAuthn config refuses wrong host, HTTP public origin, path and unapproved preview",()=>{
 const valid={APP_ORIGIN:"https://app.example.invalid",SYSWORK_WEBAUTHN_ORIGIN:"https://app.example.invalid",SYSWORK_WEBAUTHN_RP_ID:"app.example.invalid"};
 assert.deepEqual(configuredWebAuthn(valid),{origin:valid.APP_ORIGIN,rpID:"app.example.invalid"});
 assert.equal(configuredWebAuthn({...valid,SYSWORK_WEBAUTHN_RP_ID:"example.invalid"}),null);
 assert.equal(configuredWebAuthn({...valid,SYSWORK_WEBAUTHN_ORIGIN:valid.APP_ORIGIN+"/foo"}),null);
 assert.equal(configuredWebAuthn({...valid,APP_ORIGIN:"https://other.example.invalid"}),null);
 assert.equal(configuredWebAuthn({...valid,APP_ORIGIN:"http://app.example.invalid",SYSWORK_WEBAUTHN_ORIGIN:"http://app.example.invalid"}),null);
});
test("Passkeys: signed WebAuthn, origin/UV/replay, policy, revocation and password reset",async()=>{
  const db=new Client({connectionString:process.env.DATABASE_ADMIN_URL});
  const runtime=new Client({connectionString:process.env.DATABASE_URL});
  assert.match(new URL(process.env.DATABASE_ADMIN_URL!).pathname,/^\/sw_test_[a-f0-9]{32}$/);
  const origin=process.env.SYSWORK_WEBAUTHN_ORIGIN!,rp=process.env.SYSWORK_WEBAUTHN_RP_ID!;
  const email="pk-"+randomUUID()+"@example.invalid",actor=randomUUID(),pw=process.env.DEMO_PASSWORD!;
  const request=(path:string,body?:object,cookie="",base=process.env.API_URL!,requestOrigin=origin)=>fetch(base+path,{
    method:body===undefined?"GET":"POST",
    headers:{"x-syswork-request":"1","content-type":"application/json","x-forwarded-for":"198.51.100.20",cookie,origin:requestOrigin},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const login=(factor?:string,password=pw,base=process.env.API_URL!)=>request("login",{email,password,...(factor?{factor}:{})},"",base);
  const cookie=(r:Response)=>r.headers.get("set-cookie")?.split(";")[0]||"";
  const fail=async(r:Response,status:number,code?:string)=>{
    assert.equal(r.status,status,(await r.clone().text()).slice(0,240));assert.equal(r.headers.has("set-cookie"),false);
    if(code)assert.equal((await r.json()).code,code);
  };
  const ok=async(r:Response)=>{assert.equal(r.status,201,(await r.clone().text()).slice(0,240));return r.json()};
  // Software test authenticator: real ES256 key and WebAuthn data/signature.
  // Private key remains only in this synthetic test process.
  const {publicKey,privateKey}=generateKeyPairSync("ec",{namedCurve:"P-256"});
  const jwk=publicKey.export({format:"jwk"}),cred=randomBytes(32),credId=b64(cred),userHandle=b64(Buffer.from(actor));
  const cose=encodeCBOR(new Map<string|number,CBORType>([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x!,"base64url"))],[-3,new Uint8Array(Buffer.from(jwk.y!,"base64url"))]]));
  const client=(type:string,challenge:string,o=origin,crossOrigin=false)=>Buffer.from(JSON.stringify({type,challenge,origin:o,crossOrigin}));
  const header=(flags:number,counter:number,rpId=rp)=>{const c=Buffer.alloc(4);c.writeUInt32BE(counter);return Buffer.concat([sha(rpId),Buffer.from([flags]),c]);};
  const registration=(challenge:string,uv=true)=>{
    const len=Buffer.alloc(2);len.writeUInt16BE(cred.length);
    const authData=Buffer.concat([header(uv?0x45:0x41,0),Buffer.alloc(16),len,cred,Buffer.from(cose)]);
    const att=encodeCBOR(new Map<string|number,CBORType>([["fmt","none"],["authData",new Uint8Array(authData)],["attStmt",new Map()]]));
    return {id:credId,rawId:credId,type:"public-key",clientExtensionResults:{},
      response:{clientDataJSON:b64(client("webauthn.create",challenge)),attestationObject:b64(att),transports:["internal"]}};
  };
  const assertion=(challenge:string,counter:number,uv=true,o=origin,rpId=rp,crossOrigin=false)=>{
    const c=client("webauthn.get",challenge,o,crossOrigin),authData=header(uv?0x05:0x01,counter,rpId);
    return {id:credId,rawId:credId,type:"public-key",clientExtensionResults:{},response:{
      clientDataJSON:b64(c),authenticatorData:b64(authData),signature:b64(sign("sha256",Buffer.concat([authData,sha(c)]),privateKey)),userHandle}};
  };
  const policy=process.env.POLICY_API_URL!;
  assert.ok(policy);
  await db.connect();await runtime.connect();
  try{
    await db.query("insert into accounts(id,email,name,password) select $1,$2,'PK synthetic',password from accounts where email='admin@aurora.example'",[actor,email]);
    const tenant=randomUUID(),branch=randomUUID();
    await db.query("insert into organizations(id,name,slug) values($1,'Isolated PK test',$2)",[tenant,"pk-test-"+tenant]);
    await db.query("insert into branches(id,tenant,name) values($1,$2,'Isolated')",[branch,tenant]);
    await db.query("insert into memberships(actor,tenant,branch,role) values($1,$2,$3,'admin')",[actor,tenant,branch]);
    await fail(await login(undefined,pw,policy),403,"MFA_ENROLL_REQUIRED");
    // A legacy session issued with policy disabled cannot access a policy-enabled API.
    const first=await login();assert.equal(first.status,201);
    const c0=cookie(first);assert.ok(c0);
    await fail(await request("me",undefined,c0,policy),401);
    const setup=await ok(await request("identity/mfa/enroll",{password:pw},c0));
    const totp=new TOTP({secret:setup.secret});
    await ok(await request("identity/mfa/confirm",{version:setup.version,code:totp.generate()},c0));
    const mfa=await login(setup.recoveryCodes[0],pw,policy);assert.equal(mfa.status,201);
    const session=cookie(mfa);
    assert.equal((await request("me",undefined,session,policy)).status,200);
    const inviteEmail="pk-invite-"+randomUUID()+"@example.invalid";
    const invitation=await ok(await request("invitations",{email:inviteEmail,role:"financeiro"},session,policy));
    await fail(await request("invitations/accept",{token:invitation.token,tenant,branch,name:"Unenrolled finance",password:randomUUID()},"",policy),403,"MFA_ENROLL_REQUIRED");
    assert.equal((await db.query("select 1 from accounts where email=$1",[inviteEmail])).rowCount,0);
    const other=await login(setup.recoveryCodes[1]);assert.equal(other.status,201);
    const cOther=cookie(other);
    const status=await (await request("identity/passkeys",undefined,session)).json();
    assert.equal(status.configured,true);assert.deepEqual(status.credentials,[]);
    await fail(await request("identity/passkeys/register/options",{password:pw,factor:setup.recoveryCodes[2],label:"Synthetic"},session,process.env.API_URL!,process.env.APP_ORIGIN!),403,"PASSKEY_ORIGIN");
    const start=await ok(await request("identity/passkeys/register/options",{password:pw,factor:setup.recoveryCodes[2],label:"Synthetic"},session));
    assert.equal(start.options.authenticatorSelection.userVerification,"required");
    const reg=registration(start.options.challenge);
    await fail(await request("identity/passkeys/register/verify",{id:start.id,response:reg},cOther),403,"PASSKEY_INVALID");
    await fail(await request("identity/passkeys/register/verify",{id:start.id,response:registration(start.options.challenge,false)},session),403,"PASSKEY_INVALID");
    await ok(await request("identity/passkeys/register/verify",{id:start.id,response:reg},session));
    await fail(await request("identity/passkeys/register/verify",{id:start.id,response:reg},session),403,"PASSKEY_INVALID");
    await assert.rejects(runtime.query("select * from account_passkeys"),(e:any)=>e.code==="42501");
    await assert.rejects(runtime.query("select * from passkey_challenges"),(e:any)=>e.code==="42501");
    const list=await (await request("identity/passkeys",undefined,session)).json();
    assert.equal(list.credentials[0].label,"Synthetic");
    assert.equal(list.credentials[0].public_key,undefined);

    const options=await ok(await request("identity/passkeys/login/options",{email,password:pw}));
    assert.equal(options.options.userVerification,"required");
    await fail(await request("identity/passkeys/login/verify",{id:options.id,response:assertion(options.options.challenge,1,false)}),401,"PASSKEY_INVALID");
    await fail(await request("identity/passkeys/login/verify",{id:options.id,response:assertion(options.options.challenge,1,true,"https://other.invalid")}),401,"PASSKEY_INVALID");
    const signed=assertion(options.options.challenge,1);
    const results=await Promise.all([request("identity/passkeys/login/verify",{id:options.id,response:signed},"",policy),
      request("identity/passkeys/login/verify",{id:options.id,response:signed},"",policy)]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,401]);
    const pk=cookie(results.find(r=>r.status===201)!);
    assert.equal((await request("me",undefined,pk,policy)).status,200);
    await fail(await request("identity/passkeys/login/verify",{id:options.id,response:signed}),401,"PASSKEY_INVALID");
    assert.equal(Number((await db.query("select counter from account_passkeys where credential_id=$1",[credId])).rows[0].counter),1);

    // Password change invalidates even an already-authorized login challenge.
    const stale=await ok(await request("identity/passkeys/login/options",{email,password:pw}));
    const key=await ok(await request("activation/key",{password:pw},pk));
    const newPassword=randomUUID()+"Aa1!";
    await ok(await request("activation/recover",{token:key.token,password:newPassword}));
    await fail(await request("identity/passkeys/login/verify",{id:stale.id,response:assertion(stale.options.challenge,2)}),401,"PASSKEY_INVALID");
    await fail(await request("me",undefined,pk),401);
    const fresh=await ok(await request("identity/passkeys/login/options",{email,password:newPassword}));
    await fail(await request("identity/passkeys/login/verify",{id:fresh.id,response:assertion(fresh.options.challenge,1)}),401,"PASSKEY_INVALID");
    const valid=await request("identity/passkeys/login/verify",{id:fresh.id,response:assertion(fresh.options.challenge,2)});
    assert.equal(valid.status,201);const after=cookie(valid);
    await ok(await request("identity/passkeys/revoke",{id:credId,password:newPassword,factor:setup.recoveryCodes[3]},after));
    await fail(await request("me",undefined,after),401);
    await fail(await request("identity/passkeys/login/options",{email,password:newPassword}),403,"PASSKEY_UNAVAILABLE");
    await fail(await login(undefined,newPassword,policy),401,"MFA_REQUIRED");
    assert.equal((await login(setup.recoveryCodes[4],newPassword,policy)).status,201);
  }finally{await runtime.end();await db.end()}
});
