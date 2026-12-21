// Offline, deployment-bound Ed25519 evidence. Private signing keys belong only
// to the independent audit runner, never the application or its database.
import {createPrivateKey,createPublicKey,sign,verify,type KeyObject} from "node:crypto";
import {z} from "zod";

export const checkpointSchema=z.strictObject({
  version:z.literal(1),schema:z.string().min(1).max(128),capturedAt:z.iso.datetime(),
  scopes:z.array(z.strictObject({
    tenant:z.uuid(),branch:z.uuid(),seq:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
    head:z.string().regex(/^[a-f0-9]{64}$/),
  })),
});
const deploymentSchema=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/);
const envelopeSchema=z.strictObject({
  format:z.literal("syswork.audit.ed25519.v1"),deployment:deploymentSchema,
  checkpoint:checkpointSchema,signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
});
export type Checkpoint=z.infer<typeof checkpointSchema>;
export function canonical(checkpoint:unknown):Checkpoint{
  const c=checkpointSchema.parse(checkpoint);
  const scopes=c.scopes.map(s=>({tenant:s.tenant,branch:s.branch,seq:s.seq,head:s.head}))
    .sort((a,b)=>(a.tenant+":"+a.branch).localeCompare(b.tenant+":"+b.branch,"en"));
  const seen=new Set<string>();
  for(const s of scopes){
    const id=s.tenant+":"+s.branch;
    if(seen.has(id)||((s.seq==="0")!==(s.head==="0".repeat(64))))throw Error("Invalid checkpoint scope");
    seen.add(id);
  }
  return {version:1,schema:c.schema,capturedAt:c.capturedAt,scopes};
}
const domain="syswork.audit.ed25519.v1" as const;
function bytes(deployment:string,checkpoint:Checkpoint){
  return Buffer.from(JSON.stringify({format:domain,deployment,checkpoint}),"utf8");
}
function ed25519(key:KeyObject){if(key.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return key}
export function signCheckpoint(checkpoint:unknown,deployment:string,privatePem:string){
  deploymentSchema.parse(deployment);
  const c=canonical(checkpoint);
  const signature=sign(null,bytes(deployment,c),ed25519(createPrivateKey(privatePem))).toString("base64");
  return {format:domain,deployment,checkpoint:c,signature};
}
export function verifyCheckpoint(envelope:unknown,deployment:string,publicPem:string):Checkpoint{
  const e=envelopeSchema.parse(envelope);
  if(e.deployment!==deploymentSchema.parse(deployment))throw Error("Unexpected deployment");
  const c=canonical(e.checkpoint),signature=Buffer.from(e.signature,"base64");
  if(signature.length!==64||signature.toString("base64")!==e.signature||
    !verify(null,bytes(e.deployment,c),ed25519(createPublicKey(publicPem)),signature))throw Error("Invalid signature");
  return c;
}
