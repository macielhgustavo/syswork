// Separate managed runner; monitor uses public pins + bucket read access only.
// Do not supply runtime, maintenance, or administrative database credentials.
import {readFileSync,statSync} from "node:fs";
import {inspectAuditStore,publishAuditRecord,checkAuditFreshness,type Anchor} from "../packages/security/audit-chain";
import {s3AuditStore} from "../packages/security/audit-s3";
import {readAuditCheckpoint} from "../packages/db/audit-reader";
async function main(){
  const env=process.env,mode=process.argv[2];
  if(!["publish","verify"].includes(mode)||process.argv.length!==3||env.DATABASE_URL||env.DATABASE_ADMIN_URL||env.VERCEL||
    Object.keys(env).some(k=>/^SYSWORK_(OPERATION|IDENTITY|CONSOLE|WORKER|LEAD|CNH_ROTATION|MFA_ROTATION)_DB_URL$/.test(k)&&env[k]))throw Error("Invalid runner");
  const required=(k:string)=>{const v=env["SYSWORK_AUDIT_"+k];if(!v)throw Error("Missing audit configuration");return v};
  const deployment=required("DEPLOYMENT_ID");
  const publicKeys:unknown=JSON.parse(readFileSync(required("PUBLIC_RING_FILE"),"utf8"));
  if(!publicKeys||typeof publicKeys!=="object"||Array.isArray(publicKeys))throw Error("Invalid key pins");
  const entries=Object.entries(publicKeys);
  if(!entries.length||entries.length>32||entries.some(([id,pem])=>!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)||typeof pem!=="string"||pem.length>1024||!pem.includes("BEGIN PUBLIC KEY")))throw Error("Invalid public pins");
  const keys=new Map(entries as [string,string][]);
  const anchor:Anchor=JSON.parse(readFileSync(required("ANCHOR_FILE"),"utf8"));
  const maximumAge=Number(required("MAX_AGE_SECONDS"));
  const store=s3AuditStore({bucket:required("BUCKET"),region:required("REGION"),owner:required("BUCKET_OWNER"),prefix:required("PREFIX"),deployment,retentionDays:Number(required("RETENTION_DAYS"))});
  if(mode==="verify"){
    if(env.SYSWORK_AUDIT_SIGNING_KEY_FILE||env.SYSWORK_AUDIT_READER_URL)throw Error("Monitor must be independent");
    const result=await inspectAuditStore(store,deployment,keys,anchor);
    if(!result.latest)throw Error("No evidence");
    checkAuditFreshness(result.latest,maximumAge);
    console.log(JSON.stringify({ready:true,...result.anchor,capturedAt:result.latest.checkpoint.capturedAt}));
  }else{
    const file=required("SIGNING_KEY_FILE"),keyId=required("SIGNING_KEY_ID");
    const st=statSync(file);if(!st.isFile()||st.size>8192||(st.mode&0o077)!==0)throw Error("Unsafe private key mount");
    const result=await publishAuditRecord(store,deployment,keys,anchor,keyId,readFileSync(file,"utf8"),p=>readAuditCheckpoint(required("READER_URL"),p,{database:required("DB_NAME"),schema:required("DB_SCHEMA")}),maximumAge);
    console.log(JSON.stringify({ready:true,...result}));
  }
}
main().catch(()=>{console.error("Arquivo independente de auditoria recusado; verifique continuidade, retenção e identidade do runner.");process.exitCode=1});
