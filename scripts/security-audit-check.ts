// Run from an independent verifier, with a separately provisioned read-only
// connection. Stdout is metadata only; keep checkpoints in external WORM storage.
import {readFileSync} from "node:fs";
import {Client} from "pg";
import {z} from "zod";
import {connectionOptions} from "../packages/db/connection";
const previousSchema=z.strictObject({version:z.literal(1),schema:z.string(),capturedAt:z.iso.datetime(),scopes:z.array(z.strictObject({
 tenant:z.uuid(),branch:z.uuid(),seq:z.string().regex(/^\d+$/),head:z.string().regex(/^[a-f0-9]{64}$/),
}))});
async function main(){
const url=process.env.SYSWORK_AUDIT_READER_URL;
if(!url)throw Error("Configure apenas a conexão separada SYSWORK_AUDIT_READER_URL.");
const address=new URL(url);
if(!["127.0.0.1","localhost","[::1]"].includes(address.hostname)&&
 !address.hostname.endsWith(".pooler.supabase.com")&&address.searchParams.get("sslmode")!=="verify-full")
 throw Error("A conexão de auditoria externa exige verificação TLS completa.");
const db=new Client(connectionOptions(url));
await db.connect();
try{
 await db.query("begin isolation level repeatable read read only");
 const roles=(await db.query(`select rolname,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication from pg_roles
 where pg_has_role(current_user,oid,'MEMBER')`)).rows;
 const login=(await db.query("select current_user role,current_schema() schema")).rows[0];
 if(login.role==="syswork_runtime"||login.role==="syswork_audit_reader"||
 !roles.some(r=>r.rolname==="syswork_audit_reader")||roles.some(r=>![login.role,"syswork_audit_reader"].includes(r.rolname)||r.rolsuper||r.rolbypassrls||r.rolcreaterole||r.rolcreatedb||r.rolreplication))
  throw Error("A auditoria exige login independente sem privilégios administrativos ou de runtime.");
 await db.query("set local role syswork_audit_reader");
 const result=await db.query("select * from security_audit_verify() order by tenant,branch");
 if(result.rows.some(r=>Number(r.issues)!==0))throw Error("Divergência de integridade da auditoria.");
 const scopes=result.rows.map(r=>({tenant:r.tenant,branch:r.branch,seq:String(r.events),head:r.head_hash}));
 const path=process.argv[2];
 if(path){
  const previous=previousSchema.parse(JSON.parse(readFileSync(path,"utf8")));
  if(previous.schema!==login.schema)throw Error("Checkpoint pertence a outro schema.");
  for(const p of previous.scopes){
   const now=scopes.find(r=>r.tenant===p.tenant&&r.branch===p.branch);
   if(!now||BigInt(now.seq)<BigInt(p.seq))throw Error("Regressão ou escopo removido desde checkpoint externo.");
   if(p.seq==="0"){if(p.head!=="0".repeat(64))throw Error("Checkpoint inicial inválido.");continue}
   const anchor=(await db.query("select seal_hash from audit_seals where tenant=$1 and branch=$2 and seq=$3",[p.tenant,p.branch,p.seq])).rows[0];
   if(anchor?.seal_hash!==p.head)throw Error("Checkpoint externo não corresponde ao histórico atual.");
  }
 }
 console.log(JSON.stringify({version:1,schema:login.schema,capturedAt:new Date().toISOString(),scopes},null,2));
}finally{await db.query("rollback").catch(()=>{});await db.end()}

}
main().catch(()=>{console.error("Verificação independente falhou; confira configuração, permissões e integridade sem divulgar detalhes da conexão.");process.exitCode=1});
