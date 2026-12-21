import pg from "pg";
import {existsSync} from "node:fs";
if(existsSync(".env"))process.loadEnvFile(".env");
const url=new URL(process.env.DATABASE_ADMIN_URL||"");
if(!["127.0.0.1","localhost","[::1]"].includes(url.hostname))
  throw Error("Use o banco de homologação isolado em loopback; não consulte produção por este comando.");
const db=new pg.Client({connectionString:url.href});
await db.connect();
try{
  await db.query("begin read only");
  const {rows:[r]}=await db.query(`select count(*)::int total,
    count(*) filter(where web_mfa_actor_enrolled(a.id))::int enrolled,
    count(*) filter(where exists(select 1 from account_passkeys k where k.actor=a.id))::int passkeys
    from accounts a where a.active and web_mfa_actor_critical(a.id)`);
  console.log(JSON.stringify({criticalAccounts:r.total,mfaEnrolled:r.enrolled,passkeysRegistered:r.passkeys,
    missingMfa:r.total-r.enrolled,ready:r.total===r.enrolled},null,2));
  if(r.total!==r.enrolled)process.exitCode=1;
}finally{await db.query("rollback").catch(()=>{});await db.end()}
