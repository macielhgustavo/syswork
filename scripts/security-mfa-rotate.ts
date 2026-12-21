// Offline maintenance runner. Environment is injected by its provisioner;
// deliberately does not load .env or use legacy/admin application DB URLs.
import {Client} from "pg";
import {connectionOptions} from "../packages/db/connection";
import {createFactorCrypto} from "../packages/security/mfa-crypto";
import {rotateFactors} from "../packages/security/mfa-rotation";

async function main(){
  const mode=process.argv[2];
  if(!["plan","apply","verify"].includes(mode)||process.argv.length!==3)throw Error("Invalid mode");
  const url=new URL(process.env.SYSWORK_MFA_ROTATION_DB_URL||"");
  const name=process.env.SYSWORK_DB_NAME,schema=process.env.SYSWORK_DB_SCHEMA;
  const target=Number(process.env.SYSWORK_MFA_ROTATION_MIN_VERSION);
  if(!name||!schema||url.username!=="syswork_mfa_rotator"||!url.password||decodeURIComponent(url.pathname.slice(1))!==name||
    !["postgres:","postgresql:"].includes(url.protocol)||url.hash||
    process.env.DATABASE_URL||process.env.DATABASE_ADMIN_URL||process.env.VERCEL||
    mode==="apply"&&process.env.SYSWORK_MFA_ROTATE_CONFIRM!==name||
    !Number.isSafeInteger(target)||target<1||target>999999999)throw Error("Invalid target");
  const local=["127.0.0.1","localhost","[::1]"].includes(url.hostname);
  if(!local&&!url.hostname.endsWith(".pooler.supabase.com")&&
    (url.searchParams.get("sslmode")!=="verify-full"||[...url.searchParams.keys()].some(k=>k!=="sslmode")))throw Error("TLS verification required");
  const crypto=createFactorCrypto();
  if(crypto.mode==="legacy")throw Error("Transit required");
  const db=new Client({...connectionOptions(url.href),connectionTimeoutMillis:5000,statement_timeout:5000,application_name:"syswork_mfa_rotation"});
  await db.connect();
  try{
    const r=(await db.query(`select current_database() db,current_schema() schema,current_user role,session_user login,
      rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit or
      has_schema_privilege(current_schema(),'CREATE') or
      exists(select from pg_roles p where p.rolname<>current_user and pg_has_role(current_user,p.oid,'MEMBER')) unsafe
      from pg_roles where rolname=current_user`)).rows[0];
    if(r?.role!=="syswork_mfa_rotator"||r.login!==r.role||r.db!==name||r.schema!==schema||r.unsafe)throw Error("Unexpected role");
    // Inventory and verification see a consistent snapshot without write access.
    // Apply commits one CAS at a time, so it can resume after an interruption.
    if(mode!=="apply")await db.query("begin isolation level repeatable read read only");
    try{
      const report=await rotateFactors(db,crypto,mode as "plan"|"apply"|"verify",target);
      console.log(JSON.stringify(report));
      if(!report.ready)process.exitCode=1;
    }finally{if(mode!=="apply")await db.query("rollback")}
  }finally{await db.end()}
}
main().catch(()=>{console.error("Rotação MFA recusada: confira configuração, identidade, conectividade e integridade.");process.exitCode=1});
