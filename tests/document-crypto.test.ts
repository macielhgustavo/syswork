import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {chmodSync,writeFileSync} from "node:fs";
import {createDocumentCrypto,documentVersion} from "../packages/security/document-crypto";
import {documentKeys} from "./helpers/document-keys";
test("CNH: legacy compatibility, authenticated row context, key rotation, index integrity",()=>{
  const k=documentKeys(),scope={tenant:randomUUID(),branch:randomUUID(),id:randomUUID()},value="01234567890";
  try{
    const old=createDocumentCrypto({PHOTO_SIGNING_KEY:k.legacy}),legacy=old.seal(value,scope);
    assert.equal(documentVersion(legacy.license),"legacy");
    const transition=createDocumentCrypto(k.env("transition"));
    assert.equal(transition.open(legacy,scope),value);
    const next=transition.seal(value,scope);
    assert.equal(documentVersion(next.license),"k1");
    assert.ok(transition.fingerprints(value,scope).includes(legacy.fingerprint));
    assert.ok(transition.fingerprints(value,scope).includes(next.fingerprint));
    assert.equal(transition.open(next,scope),value);
    for(const field of ["tenant","branch","id"])assert.throws(()=>transition.open(next,{...scope,[field]:randomUUID()}));
    for(const row of [{...next,suffix:"9999"},{...next,fingerprint:legacy.fingerprint},{...next,license:Buffer.from(next.license.toString().replace(/.$/,"!"))}])assert.throws(()=>transition.open(row,scope));
    assert.notEqual(transition.seal(value,{...scope,tenant:randomUUID()}).fingerprint,next.fingerprint);
    assert.equal(transition.seal(value,{...scope,id:randomUUID()}).fingerprint,next.fingerprint);
    assert.notDeepEqual(transition.seal(value,scope).license,next.license);
    const strict=createDocumentCrypto(k.env("strict","k2"));
    assert.throws(()=>strict.open(legacy,scope));
    assert.equal(strict.open(next,scope),value);
    assert.equal(strict.current(next),false);
    const newest=strict.seal(value,scope);
    assert.ok(strict.current(newest));assert.ok(strict.fingerprints(value,scope).includes(next.fingerprint));
    const retired=createDocumentCrypto(k.env("strict","k2",false));
    assert.throws(()=>retired.open(next,scope));assert.equal(retired.open(newest,scope),value);
  }finally{k.close()}
});
test("photos: bind links to deployment, tenant, branch, session, order, attachment and expiry",()=>{
  const k=documentKeys(),now=Date.now(),s={tenant:randomUUID(),branch:randomUUID(),order:randomUUID(),photo:randomUUID(),session:randomBytes(32).toString("hex"),until:now+60000};
  try{
    const legacy=createDocumentCrypto({PHOTO_SIGNING_KEY:k.legacy}).signLink(s);
    const transition=createDocumentCrypto(k.env("transition")),sig=transition.signLink(s);
    assert.ok(transition.verifyLink(s,legacy,now));assert.ok(transition.verifyLink(s,sig,now));
    for(const f of ["tenant","branch","order","photo"])assert.equal(transition.verifyLink({...s,[f]:randomUUID()},sig,now),false);
    assert.equal(transition.verifyLink({...s,session:randomBytes(32).toString("hex")},sig,now),false);
    assert.equal(transition.verifyLink({...s,until:s.until+1},sig,now),false);
    assert.equal(transition.verifyLink(s,sig,s.until+1),false);
    assert.equal(transition.verifyLink(s,sig,now-10000),false);
    const strict=createDocumentCrypto(k.env("strict","k2"));
    assert.equal(strict.verifyLink(s,legacy,now),false);
    assert.ok(strict.verifyLink(s,sig,now));
    assert.equal(createDocumentCrypto(k.env("strict","k2",false)).verifyLink(s,sig,now),false);
    assert.equal(createDocumentCrypto({...k.env("strict"),SYSWORK_DOCUMENT_DEPLOYMENT_ID:"other"}).verifyLink(s,sig,now),false);
  }finally{k.close()}
});
test("document secrets: reject shared keys, unsafe permissions, unknown modes and maintenance photo access",()=>{
  const k=documentKeys();
  try{
    const env=k.env("strict");
    assert.throws(()=>createDocumentCrypto({...env,PHOTO_SIGNING_KEY:k.legacy}));
    assert.throws(()=>createDocumentCrypto({...env,SYSWORK_DOCUMENT_CRYPTO_MODE:"unknown"}));
    assert.throws(()=>createDocumentCrypto({...env,SYSWORK_PHOTO_KEYS_FILE:env.SYSWORK_CNH_ENCRYPTION_KEYS_FILE}));
    chmodSync(env.SYSWORK_PHOTO_KEYS_FILE!,0o644);
    assert.throws(()=>createDocumentCrypto(env));
    assert.throws(()=>createDocumentCrypto(env,"cnh-maintenance"));
    const m=createDocumentCrypto({...env,SYSWORK_PHOTO_KEYS_FILE:""},"cnh-maintenance");
    assert.throws(()=>m.signLink({} as never));assert.throws(()=>m.verifyLink({} as never,"x"));
    chmodSync(env.SYSWORK_PHOTO_KEYS_FILE!,0o600);
    writeFileSync(env.SYSWORK_PHOTO_KEYS_FILE!,"{}");
    assert.throws(()=>createDocumentCrypto(env));
  }finally{k.close()}
});
