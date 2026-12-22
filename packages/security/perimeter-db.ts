import { Pool } from "pg";
import { connectionOptions } from "../db/connection";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ProxyMode, TrafficClass } from "./perimeter-policy";

export type PerimeterMode="off"|"observe"|"enforce";
export type Role="perimeter"|"perimeter_monitor";
const invalid=()=>Error("Configuração ou identidade do perímetro inválida.");
export const deployment=(env:Partial<NodeJS.ProcessEnv>)=> {
  const id=env.SYSWORK_PERIMETER_DEPLOYMENT_ID;
  if(!id||! /^[a-zA-Z0-9_-]{1,64}$/.test(id))throw invalid();
  return id;
};
export function perimeterConfig(env=process.env){
  const mode=env.SYSWORK_PERIMETER_MODE||"off",proxy=env.SYSWORK_PERIMETER_PROXY||"direct";
  if(!["off","observe","enforce"].includes(mode)||!["direct","loopback-proxy","vercel-edge"].includes(proxy))throw invalid();
  if(mode==="off")return {mode:"off" as const};
  const url=perimeterConnection("perimeter",env);
  const synthetic=env.APP_MODE==="demo"&&/^sw_test_[a-f0-9]{32}$/.test(env.SYSWORK_DB_NAME||"")&&new URL(url).hostname==="127.0.0.1";
  if((env.VERCEL==="1"&&proxy!=="vercel-edge"&&!synthetic)||(env.VERCEL!=="1"&&proxy==="vercel-edge"))throw invalid();
  const file=env.SYSWORK_PERIMETER_KEY_FILE;
  if(!file||!isAbsolute(file))throw invalid();
  const stat=statSync(file);
  if(!stat.isFile()||stat.size>128||(stat.mode&0o077)!==0)throw invalid();
  const raw=readFileSync(file,"utf8").trim();
  if(!/^[0-9a-f]{64}$/i.test(raw))throw invalid();
  return {mode:mode as Exclude<PerimeterMode,"off">,proxy:proxy as ProxyMode,key:Buffer.from(raw,"hex"),deployment:deployment(env)};
}
export function perimeterConnection(role:Role,env:Partial<NodeJS.ProcessEnv>){
  const value=env["SYSWORK_"+role.toUpperCase()+"_DB_URL"];
  if(!value||env.SYSWORK_DB_ISOLATION!=="1"||env.DATABASE_URL||env.DATABASE_ADMIN_URL||env.VERCEL_ENV==="preview"||!env.SYSWORK_DB_NAME)throw invalid();
  let u:URL;
  try{u=new URL(value);if(decodeURIComponent(u.pathname.slice(1))!==env.SYSWORK_DB_NAME)throw invalid()}catch{throw invalid()}
  const local=["127.0.0.1","localhost","[::1]"].includes(u.hostname),pooler=u.hostname.endsWith(".pooler.supabase.com");
  if(!["postgres:","postgresql:"].includes(u.protocol)||!u.password||u.hash||
    u.searchParams.getAll("sslmode").length>1||![...u.searchParams.keys()].every(k=>k==="sslmode")||
    (!local&&!pooler&&u.searchParams.get("sslmode")!=="verify-full")||
    (!local&&pooler&&u.searchParams.has("sslmode")&&u.searchParams.get("sslmode")!=="verify-full")||
    !(decodeURIComponent(u.username)==="syswork_"+role||(pooler&&decodeURIComponent(u.username).startsWith("syswork_"+role+"."))))throw invalid();
  return value;
}
export function perimeterPool(role:Role,env=process.env){
  const pool=new Pool({...connectionOptions(perimeterConnection(role,env)),max:role==="perimeter"?4:1,
    idleTimeoutMillis:5000,connectionTimeoutMillis:1000,statement_timeout:1000,query_timeout:1500});
  pool.on("error",()=>console.error(JSON.stringify({event:"perimeter.connection_lost",role})));
  return pool;
}
export async function assertPerimeterRole(pool:Pool,role:Role,env=process.env){
  const r=(await pool.query(`select current_database() db,current_schema() schema,current_user role,session_user login,
    rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,
    has_schema_privilege(current_schema(),'CREATE') creates,
    exists(select from pg_roles where rolname<>current_user and pg_has_role(current_user,oid,'MEMBER')) inherits,
    exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=current_schema() and c.relkind in ('r','p','v','m','f')
      and (pg_has_role(current_user,c.relowner,'MEMBER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') or
      has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) table_access,
    array(select p.proname::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=current_schema()
      and (p.prosecdef or p.proname='perimeter_take') and has_function_privilege(current_user,p.oid,'EXECUTE') order by p.proname) functions
    from pg_roles where rolname=current_user`)).rows[0];
  const expected=role==="perimeter"?"perimeter_admit":"perimeter_snapshot";
  if(!r||r.db!==env.SYSWORK_DB_NAME||r.schema!==(env.SYSWORK_DB_SCHEMA||"public")||r.role!=="syswork_"+role||r.login!==r.role||!r.rolcanlogin||
    [r.rolinherit,r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.creates,r.inherits,r.table_access].some(Boolean)||
    r.functions.length!==1||r.functions[0]!==expected)throw invalid();
}
export async function admit(pool:Pool,stage:"edge"|"actor"|"console",traffic:TrafficClass,first:number,second:number){
  const n=(await pool.query("select perimeter_admit($1,$2,$3,$4) retry",[stage,traffic,first,second])).rows[0]?.retry;
  if(!Number.isInteger(n)||n<0||n>60)throw invalid();
  return n as number;
}
