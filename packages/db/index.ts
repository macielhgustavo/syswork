import { attachDatabasePool } from "@vercel/functions";
import { existsSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
import { connectionOptions, validDeployment, serviceConnection, serviceRoles, type Service } from "./connection";
const serverless = process.env.VERCEL === "1";
if (!serverless && !process.env.SYSWORK_MANAGED_ENV && existsSync(".env"))
  process.loadEnvFile(".env");
export function isolatedServices(env=process.env) {
  const flag=env.SYSWORK_DB_ISOLATION||"0";
  if(flag!=="0"&&flag!=="1")throw Error("Configuração de serviços inválida.");
  return flag==="1";
}
const pools=new Map<Service|"legacy",Pool>();
export function servicePool(service:Service):Pool {
  const isolated=isolatedServices(),key=isolated?service:"legacy";
  let client=pools.get(key);
  if(!client){
    const url=isolated?serviceConnection(service,process.env):process.env.DATABASE_URL;
    client=new Pool({
      ...connectionOptions(url),max:isolated?(serverless?2:4):(serverless?3:12),
      connectionTimeoutMillis:8000,idleTimeoutMillis:serverless?5000:10000,
      statement_timeout:serverless?undefined:10000,
    });
    if(serverless)attachDatabasePool(client);
    client.on("error",()=>console.error(JSON.stringify({event:"database.connection_lost",service:key})));
    pools.set(key,client);
  }
  return client;
}
// Backward-compatible export used by operational scripts/seed. In isolated mode
// it is the least-privilege operation connection, never the identity connection.
export const pool=new Proxy({} as Pool,{get(_target,key){
  const actual=servicePool("operation");
  const value=Reflect.get(actual,key,actual);
  return typeof value==="function"?value.bind(actual):value;
}});
export async function requireRestrictedRole(service:Service="operation") {
  const isolated=isolatedServices();
  const r=(await servicePool(service).query(
    `select rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,
      current_database() as database,current_schema() as schema,current_user as role,session_user as login,
      has_schema_privilege(current_schema(),'CREATE') as creates,
      exists(select from pg_roles inherited where inherited.rolname<>current_user
        and pg_has_role(current_user,inherited.oid,'MEMBER')) as inherited_roles,
      exists(select from pg_namespace where nspname='syswork' and has_schema_privilege(oid,'USAGE')) as legacy
    from pg_roles where rolname=current_user`
  )).rows[0];
  if (!r || r.rolsuper || r.rolbypassrls || r.rolcreaterole || r.rolcreatedb || r.rolreplication || r.creates || r.inherited_roles)
    throw Error("Conexão deve usar uma role restrita sem herança privilegiada.");
  if(isolated){
    if(r.role!==serviceRoles[service]||r.login!==r.role||r.schema!==(process.env.SYSWORK_DB_SCHEMA||"public")||
      r.database!==process.env.SYSWORK_DB_NAME||process.env.VERCEL_ENV==="preview")
      throw Error("Identidade ou destino de serviço inesperado.");
    // Verify an essential deny boundary at startup (including column grants).
    const result=(await servicePool(service).query(`select
     has_any_column_privilege(current_user,'sessions','SELECT') raw_session,
     has_column_privilege(current_user,'accounts','password','SELECT') password,
     has_function_privilege(current_user,'security_session_issue(uuid,text,boolean,text,boolean)','EXECUTE') issue,
     has_function_privilege(current_user,'console_start(uuid,text,text,text,text)','EXECUTE') console,
     has_function_privilege(current_user,'retention_tick()','EXECUTE') retention`)).rows[0];
    if(result.raw_session||result.password||result.issue!==(service==="identity")||
      result.console!==(service==="console")||result.retention!==(service==="worker"))
      throw Error("Fronteira de privilégios de serviço inválida.");
  }else if(serverless&&!validDeployment(r,process.env)){
    throw Error("Papel ou schema inesperado no banco do Syswork.");
  }
}
export async function requireApiRoles(){
  await requireRestrictedRole();
  if(isolatedServices())for(const s of ["identity","console","lead"] as const)await requireRestrictedRole(s);
}
export type Db = PoolClient;
export type Scope = {tenant:string;branch:string;actor:string;role:string};
export async function transaction<T>(fn:(db:Db)=>Promise<T>,service:Service="operation"){
  const db=await servicePool(service).connect();
  let discard=false;
  try{
    await db.query("BEGIN");
    const result=await fn(db);
    await db.query("COMMIT");
    return result;
  }catch(error){
    try{await db.query("ROLLBACK")}catch{discard=true}
    throw error;
  }finally{db.release(discard)}
}
export const identityTransaction=<T>(fn:(db:Db)=>Promise<T>)=>transaction(fn,"identity");
export const consoleTransaction=<T>(fn:(db:Db)=>Promise<T>)=>transaction(fn,"console");
export const workerTransaction=<T>(fn:(db:Db)=>Promise<T>)=>transaction(fn,"worker");
export async function setScope(db:Db,s:Pick<Scope,"tenant"|"branch">){
  await db.query("select set_config('app.tenant',$1,true),set_config('app.branch',$2,true)",[s.tenant,s.branch]);
}
