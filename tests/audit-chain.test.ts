import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,randomUUID,createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {auditAnchor,genesis,signAuditRecord,verifyAuditRecord,inspectAuditStore,publishAuditRecord,checkAuditFreshness,type AuditEnvelope,type AuditStore} from "../packages/security/audit-chain";
import {s3AuditStore} from "../packages/security/audit-s3";
import type {Checkpoint} from "../packages/db/audit-checkpoint";
const pair=()=>generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
const scope={tenant:randomUUID(),branch:randomUUID(),seq:"1",head:"a".repeat(64)};
const checkpoint=(n="1",at=new Date().toISOString()):Checkpoint=>({version:1,schema:"public",capturedAt:at,scopes:[{...scope,seq:n,head:n==="1"?scope.head:"b".repeat(64)}]});
test("Audit chain: pinned keys, rotation, append conflict, trusted anchor, anti-rollback and stale evidence",async()=>{
  const k=pair(),next=pair(),keys=new Map([["a",k.publicKey],["b",next.publicKey]]);
  const records=new Map<number,AuditEnvelope>();
  const store:AuditStore={inventory:async()=>[...records.keys()],read:async i=>structuredClone(records.get(i)),append:async(i,r)=>{if(records.has(i))throw Error("409");records.set(i,r)}};
  const a=await publishAuditRecord(store,"test",keys,genesis,"a",k.privateKey,async prior=>{assert.equal(prior,undefined);return checkpoint()},60);
  const b=await publishAuditRecord(store,"test",keys,a,"b",next.privateKey,async prior=>{assert.equal(prior?.scopes[0].seq,"1");return checkpoint("2")},60);
  assert.equal(b.sequence,2);assert.deepEqual((await inspectAuditStore(store,"test",keys,a)).anchor,b);
  const original=records.get(2)!;
  assert.throws(()=>verifyAuditRecord(original,"prod",keys));
  assert.throws(()=>verifyAuditRecord(original,"test",new Map([["a",k.publicKey]])));
  records.set(2,{...original,previous:"d".repeat(64)});
  await assert.rejects(inspectAuditStore(store,"test",keys,a));
  records.set(2,signAuditRecord(checkpoint("2"),"test","b",next.privateKey,{sequence:1,digest:"f".repeat(64)}));
  await assert.rejects(inspectAuditStore(store,"test",keys,a));
  records.set(2,signAuditRecord(checkpoint("1"),"test","b",next.privateKey,a));
  await assert.rejects(inspectAuditStore(store,"test",keys,b));
  records.set(2,original);
  await assert.rejects(publishAuditRecord(store,"test",keys,b,"b",next.privateKey,async()=>checkpoint("1"),60));
  records.delete(2);
  await assert.rejects(inspectAuditStore(store,"test",keys,b));
  records.set(2,original);
  records.delete(1);
  await assert.rejects(inspectAuditStore(store,"test",keys,a));
  assert.throws(()=>checkAuditFreshness(original,60,Date.now()+61000));
  assert.throws(()=>checkAuditFreshness(original,60,Date.now()-31000));
});
test("S3 adapter: conditional creation, immutable retention, version-specific SHA256 readback and reject forks",async()=>{
  const k=pair(),keys=new Map([["key",k.publicKey]]);
  const objects=new Map<string,{body:Buffer;version:string;until:string;checksum:string}>();
  let markers=false,duplicate=false,wrongRetention=false,badChecksum=false,badRead=false;
  const store=s3AuditStore({bucket:"synthetic-audit",region:"us-east-1",owner:"123456789012",prefix:"audit/v2",deployment:"test",retentionDays:30},async args=>{
    const val=(k:string)=>args[args.indexOf(k)+1];
    assert.equal(val("--expected-bucket-owner"),"123456789012");
    const key=val("--key");
    if(args[0]==="list-object-versions"){
      const versions=[...objects].map(([Key,v])=>({Key,VersionId:v.version,IsLatest:true,Size:v.body.length}));
      return {Versions:duplicate?[...versions,...versions]:versions,DeleteMarkers:markers?[{}]:[]};
    }
    if(args[0]==="put-object"){
      assert.equal(val("--if-none-match"),"*");assert.equal(val("--object-lock-mode"),"COMPLIANCE");
      assert.ok(!objects.has(key));
      const body=await readFile(val("--body")),checksum=createHash("sha256").update(body).digest("base64");
      assert.equal(val("--checksum-sha256"),checksum);
      const v={body,checksum,version:randomUUID(),until:val("--object-lock-retain-until-date")};objects.set(key,v);
      return {VersionId:v.version,ChecksumSHA256:checksum};
    }
    const v=objects.get(key)!;assert.equal(val("--version-id"),v.version);
    if(args[0]==="get-object-retention")return {Retention:{Mode:wrongRetention?"GOVERNANCE":"COMPLIANCE",RetainUntilDate:v.until}};
    if(args[0]==="get-object"){
      assert.equal(val("--checksum-mode"),"ENABLED");
      await writeFile(args.at(-1)!,badRead?Buffer.from("{}"):v.body);
      return {VersionId:v.version,ChecksumSHA256:badChecksum?"bad":v.checksum};
    }
    throw Error("Unexpected command");
  });
  const anchor=await publishAuditRecord(store,"test",keys,genesis,"key",k.privateKey,async()=>checkpoint(),60);
  assert.equal(anchor.sequence,1);assert.deepEqual((await inspectAuditStore(store,"test",keys,anchor)).anchor,anchor);
  const record=await store.read(1) as AuditEnvelope;assert.deepEqual(auditAnchor(record),anchor);
  await assert.rejects(store.append(1,record));
  for(const fault of ["markers","duplicate","wrongRetention","badChecksum","badRead"]){
    markers=fault==="markers";duplicate=fault==="duplicate";wrongRetention=fault==="wrongRetention";badChecksum=fault==="badChecksum";badRead=fault==="badRead";
    await assert.rejects(inspectAuditStore(store,"test",keys,anchor),fault);
  }
});
