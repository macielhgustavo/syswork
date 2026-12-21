import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,randomUUID} from "node:crypto";
import {signCheckpoint,verifyCheckpoint} from "../packages/db/audit-checkpoint";

test("3: external Ed25519 evidence binds deployment, schema, sequence, scopes and timestamp",()=>{
  const keys=()=>generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
  const key=keys(),other=keys();
  const c={version:1,schema:"syswork",capturedAt:new Date().toISOString(),scopes:[
    {tenant:randomUUID(),branch:randomUUID(),seq:"9",head:"a".repeat(64)},
    {tenant:randomUUID(),branch:randomUUID(),seq:"0",head:"0".repeat(64)},
  ]};
  const envelope=signCheckpoint(c,"homolog-3",key.privateKey);
  assert.deepEqual(verifyCheckpoint(envelope,"homolog-3",key.publicKey),envelope.checkpoint);
  assert.throws(()=>verifyCheckpoint(envelope,"production",key.publicKey));
  assert.throws(()=>verifyCheckpoint(envelope,"homolog-3",other.publicKey));
  assert.throws(()=>verifyCheckpoint({...envelope,checkpoint:{...envelope.checkpoint,schema:"other"}},"homolog-3",key.publicKey));
  assert.throws(()=>verifyCheckpoint({...envelope,checkpoint:{...envelope.checkpoint,capturedAt:"2020-01-01T00:00:00Z"}},"homolog-3",key.publicKey));
  assert.throws(()=>verifyCheckpoint({...envelope,checkpoint:{...envelope.checkpoint,scopes:[{...c.scopes[0],seq:"10"},c.scopes[1]]}},"homolog-3",key.publicKey));
  assert.throws(()=>verifyCheckpoint({...envelope,checkpoint:{...envelope.checkpoint,scopes:[]}},"homolog-3",key.publicKey));
  assert.throws(()=>signCheckpoint({...c,scopes:[c.scopes[0],c.scopes[0]]},"homolog-3",key.privateKey));
  assert.throws(()=>signCheckpoint({...c,scopes:[{...c.scopes[0],seq:"0"}]},"homolog-3",key.privateKey));
  assert.throws(()=>verifyCheckpoint(c,"homolog-3",key.publicKey));
});
