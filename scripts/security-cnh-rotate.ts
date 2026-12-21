// Standalone maintenance identity, not run from application/CI credentials.
import {Client} from "pg";
import {connectionOptions} from "../packages/db/connection";
import {createDocumentCrypto} from "../packages/security/document-crypto";
import {rotateCnh} from "../packages/security/cnh-rotation";
async function main(){
  const mode=process.argv[2] as "plan"|"apply"|"verify";
  if(!["plan","apply","verify"].includes(mode)||process.argv.length!==3)throw Error("Invalid mode");
  const url=new URL(process.env.SYSWORK_CNH_ROTATION_DB_URL||"");
  const name=process.env.SYSWORK_DB_NAME,schema=process.env.SYSWORK_DB_SCHEMA;
  if(!name||!schema||url.username!=="syswork_cnh_rotator"||!url.password||decodeURIComponent(url.pathname.slice(1))!==name||
    !["postgres:","postgresql:"].includes(url.protocol)||url.hash||[...url.searchParams.keys()].some(k=>k!=="sslmode")||process.env.DATABASE_URL||process.env.DATABASE_ADMIN_URL||process.env.VERCEL||
    mode==="apply"&&process.env.SYSWORK_CNH_ROTATE_CONFIRM!==name)throw Error("Invalid target");
  const local=["127.0.0.1","localhost","[::1]"].includes(url.hostname);
  if(!local&&!url.hostname.endsWith(".pooler.supabase.com")&&
    (url.searchParams.get("sslmode")!=="verify-full"||[...url.searchParams.keys()].some(k=>k!=="sslmode")))throw Error("TLS required");
  const crypto=createDocumentCrypto(process.env,"cnh-maintenance");
  if(crypto.mode==="legacy")throw Error("Separated keys required");
  const db=new Client({...connectionOptions(url.href),connectionTimeoutMillis:5000,statement_timeout:10000,application_name:"syswork_cnh_rotation"});
  await db.connect();
  try{
    const r=(await db.query(`select current_database() db,current_schema() schema,current_user role,session_user login,
      rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit or
      has_schema_privilege(current_schema(),'CREATE') or
      exists(select from pg_roles p where p.rolname<>current_user and pg_has_role(current_user,p.oid,'MEMBER')) unsafe
      from pg_roles where rolname=current_user`)).rows[0];
    if(r?.role!=="syswork_cnh_rotator"||r.login!==r.role||r.db!==name||r.schema!==schema||r.unsafe)throw Error("Unexpected role");
    if(mode!=="apply")await db.query("begin isolation level repeatable read read only");
    try{
      const report=await rotateCnh(db,crypto,mode);
      console.log(JSON.stringify(report));
      if(!report.ready)process.exitCode=1;
    }finally{if(mode!=="apply")await db.query("rollback")}
  }finally{await db.end()}
}
main().catch(()=>{console.error("Rotação de CNH recusada; confira identidade, configuração e integridade.");process.exitCode=1});
