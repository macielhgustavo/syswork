// External audit records sign a monotonic chain, not just isolated snapshots.
// A separately trusted anchor is essential: signatures alone cannot detect
// removal of a valid suffix of old checkpoints.
import {createHash,createPrivateKey,createPublicKey,sign,verify,type KeyObject} from "node:crypto";
import {z} from "zod";
import {canonical,checkpointSchema,type Checkpoint} from "../db/audit-checkpoint";
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const identifier=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const sequence=z.int().min(1).max(999999999999);
const domain="syswork.audit.chain.v2" as const;
const content=z.strictObject({format:z.literal(domain),deployment:identifier,sequence,previous:digest,keyId:identifier,checkpoint:checkpointSchema});
const envelope=content.extend({signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/)});
export type AuditEnvelope=z.infer<typeof envelope>;
export type Anchor={sequence:number;digest:string};
export const genesis:Anchor=Object.freeze({sequence:0,digest:"0".repeat(64)});
const validAnchor=(a:Anchor)=>{z.int().min(0).max(999999999999).parse(a.sequence);digest.parse(a.digest);
  if((a.sequence===0)!==(a.digest===genesis.digest))throw Error("Invalid anchor");};
const ed=(key:KeyObject)=>{if(key.asymmetricKeyType!=="ed25519")throw Error("Ed25519 required");return key};
function payload(raw:unknown){
  const c=content.parse(raw);
  return {format:domain,deployment:c.deployment,sequence:c.sequence,previous:c.previous,keyId:c.keyId,checkpoint:canonical(c.checkpoint)};
}
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v),"utf8");
export function auditDigest(e:AuditEnvelope){
  const {signature,...rest}=envelope.parse(e);
  return createHash("sha256").update(bytes({...payload(rest),signature})).digest("hex");
}
export function auditAnchor(e:AuditEnvelope):Anchor{return {sequence:e.sequence,digest:auditDigest(e)}}
export function signAuditRecord(checkpoint:Checkpoint,deployment:string,keyId:string,pem:string,prior:Anchor):AuditEnvelope{
  validAnchor(prior);
  const p=payload({format:domain,deployment,sequence:prior.sequence+1,previous:prior.digest,keyId,checkpoint});
  return {...p,signature:sign(null,bytes(p),ed(createPrivateKey(pem))).toString("base64")};
}
export function verifyAuditRecord(raw:unknown,deployment:string,keys:ReadonlyMap<string,string>):AuditEnvelope{
  const {signature,...rest}=envelope.parse(raw),p=payload(rest);
  const pem=keys.get(p.keyId),sig=Buffer.from(signature,"base64");
  if(p.deployment!==identifier.parse(deployment)||!pem||sig.length!==64||sig.toString("base64")!==signature||!verify(null,bytes(p),ed(createPublicKey(pem)),sig))throw Error("Invalid audit record");
  return {...p,signature};
}
export function checkSuccessor(previous:AuditEnvelope|undefined,prior:Anchor,next:AuditEnvelope){
  validAnchor(prior);
  if(next.sequence!==prior.sequence+1||next.previous!==prior.digest)throw Error("Broken audit sequence");
  if(previous){
    if(auditDigest(previous)!==prior.digest||next.checkpoint.schema!==previous.checkpoint.schema||
      Date.parse(next.checkpoint.capturedAt)<Date.parse(previous.checkpoint.capturedAt))throw Error("Regressed audit snapshot");
    const scopes=new Map(next.checkpoint.scopes.map(s=>[s.tenant+"/"+s.branch,s]));
    for(const p of previous.checkpoint.scopes){
      const s=scopes.get(p.tenant+"/"+p.branch);
      if(!s||BigInt(s.seq)<BigInt(p.seq)||s.seq===p.seq&&s.head!==p.head)throw Error("Regressed audit scope");
    }
  }
}
export function checkAuditFreshness(record:AuditEnvelope,maximumAgeSeconds:number,now=Date.now()){
  z.int().min(1).max(86400).parse(maximumAgeSeconds);
  const at=Date.parse(record.checkpoint.capturedAt);
  if(at>now+30000||now-at>maximumAgeSeconds*1000)throw Error("Audit checkpoint stale or future-dated");
}
export interface AuditStore {
  // Return exactly one immutable version for each sequence, ascending. Any
  // gap, delete marker, duplicate version or unexpected object must be refused.
  inventory():Promise<number[]>;
  read(sequence:number):Promise<unknown>;
  append(sequence:number,record:AuditEnvelope):Promise<void>;
}
export async function inspectAuditStore(store:AuditStore,deployment:string,keys:ReadonlyMap<string,string>,anchor:Anchor){
  validAnchor(anchor);
  const all=await store.inventory();
  if(all.length<anchor.sequence||all.some((n,i)=>n!==i+1))throw Error("Audit inventory rolled back or discontinuous");
  if(all.length-anchor.sequence>1000)throw Error("Trusted anchor must be advanced in verified batches");
  let prior=anchor,previous:AuditEnvelope|undefined;
  if(anchor.sequence){
    previous=verifyAuditRecord(await store.read(anchor.sequence),deployment,keys);
    if(previous.sequence!==anchor.sequence||auditDigest(previous)!==anchor.digest)throw Error("Trusted audit anchor mismatch");
  }
  for(const seq of all.slice(anchor.sequence)){
    const next=verifyAuditRecord(await store.read(seq),deployment,keys);
    checkSuccessor(previous,prior,next);
    previous=next;prior=auditAnchor(next);
  }
  return {anchor:prior,latest:previous};
}
export async function publishAuditRecord(store:AuditStore,deployment:string,keys:ReadonlyMap<string,string>,anchor:Anchor,keyId:string,pem:string,capture:(prior?:Checkpoint)=>Promise<Checkpoint>,maximumAgeSeconds:number){
  const prior=await inspectAuditStore(store,deployment,keys,anchor);
  const next=signAuditRecord(await capture(prior.latest?.checkpoint),deployment,keyId,pem,prior.anchor);
  verifyAuditRecord(next,deployment,keys);checkSuccessor(prior.latest,prior.anchor,next);
  checkAuditFreshness(next,maximumAgeSeconds);
  await store.append(next.sequence,next);
  const confirmed=await inspectAuditStore(store,deployment,keys,prior.anchor);
  if(confirmed.anchor.sequence!==next.sequence||confirmed.anchor.digest!==auditDigest(next))throw Error("Audit publication not confirmed");
  return confirmed.anchor;
}
