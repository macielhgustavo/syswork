import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {chmodSync} from "node:fs";
import {createFactorCrypto,factorKeyVersion} from "../packages/security/mfa-crypto";
import {mockTransit} from "./helpers/transit-mock";

test("4A: legacy MFA ciphertext remains authenticated and actor/enrollment-bound",async()=>{
  const env={SYSWORK_MFA_KEY:randomBytes(32).toString("hex")};
  const c=createFactorCrypto(env),a=randomUUID(),v=randomUUID(),s="Z".repeat(32);
  const b=await c.seal(s,a,v);
  assert.equal(factorKeyVersion(b),0);
  assert.equal(await c.open(b,a,v),s);
  await assert.rejects(c.open(b,randomUUID(),v));
  await assert.rejects(c.open(b,a,randomUUID()));
  await assert.rejects(c.open(b+".extra",a,v));
  await assert.rejects(createFactorCrypto({SYSWORK_MFA_KEY:randomBytes(32).toString("hex")}).open(b,a,v));
  assert.throws(()=>createFactorCrypto({SYSWORK_MFA_CRYPTO_MODE:"unknown"}));
  assert.throws(()=>createFactorCrypto({SYSWORK_MFA_VAULT_URL:"https://example.invalid"}));
  assert.equal(createFactorCrypto({}).configured,false);
});

test("4A: Transit over verified HTTPS, context binding, versioned rewrap, transition and token reload",async()=>{
  const mock=await mockTransit();
  try{
    const a=randomUUID(),v=randomUUID(),s="B".repeat(32),legacyKey=randomBytes(32).toString("hex");
    const legacy=createFactorCrypto({SYSWORK_MFA_KEY:legacyKey});
    const old=await legacy.seal(s,a,v);
    const transition=createFactorCrypto({...mock.env,SYSWORK_MFA_CRYPTO_MODE:"transit-transition",SYSWORK_MFA_KEY:legacyKey});
    await transition.readiness();
    assert.equal(await transition.open(old,a,v),s);
    const first=await transition.rewrap(old,a,v,1);
    assert.equal(factorKeyVersion(first),1);
    const strict=createFactorCrypto(mock.env);
    assert.equal(await strict.open(first,a,v),s);
    await assert.rejects(strict.open(old,a,v)); // no fallback
    await assert.rejects(strict.open(first,randomUUID(),v));
    await assert.rejects(strict.open(first,a,randomUUID()));
    await assert.rejects(createFactorCrypto({...mock.env,SYSWORK_MFA_DEPLOYMENT_ID:"other"}).open(first,a,v));
    await assert.rejects(legacy.open(first,a,v));
    mock.rotate();
    const count=mock.calls.length;
    const second=await strict.rewrap(first,a,v,2);
    assert.deepEqual(mock.calls.slice(count),["rewrap"]); // no plaintext leaves Vault on normal rotation
    assert.equal(factorKeyVersion(second),2);
    assert.equal(await strict.open(second,a,v),s);
    const again=mock.calls.length;
    assert.equal(await strict.rewrap(second,a,v,2),second);
    assert.equal(mock.calls.length,again);
    await assert.rejects(strict.rewrap(second,a,v,3));
    mock.rotateToken();
    assert.equal(await strict.open(second,a,v),s);
    for(const fault of ["redirect","unavailable","malformed","oversize"] as const){
      mock.fault(fault);
      await assert.rejects(strict.seal(s,a,v));
      await assert.rejects(strict.open(second,a,v));
    }
    mock.fault(null);
    const invalidTLS=createFactorCrypto({...mock.env,SYSWORK_MFA_VAULT_CA_FILE:""});
    await assert.rejects(invalidTLS.open(second,a,v));
    assert.throws(()=>createFactorCrypto({...mock.env,SYSWORK_MFA_VAULT_URL:mock.env.SYSWORK_MFA_VAULT_URL.replace("https:","http:")}));
    assert.throws(()=>createFactorCrypto({...mock.env,SYSWORK_MFA_KEY:legacyKey}));
    assert.throws(()=>createFactorCrypto({...mock.env,SYSWORK_MFA_VAULT_KEY:"../unsafe"}));
    assert.throws(()=>createFactorCrypto({...mock.env,NODE_TLS_REJECT_UNAUTHORIZED:"0"}));
    chmodSync(mock.env.SYSWORK_MFA_VAULT_TOKEN_FILE,0o644);
    assert.throws(()=>createFactorCrypto(mock.env));
    await assert.rejects(strict.open(second,a,v));
  }finally{await mock.close()}
});
