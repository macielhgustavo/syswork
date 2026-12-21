import type {Client} from "pg";
import {factorKeyVersion,createFactorCrypto} from "./mfa-crypto";

type Crypto=ReturnType<typeof createFactorCrypto>;
type Mode="plan"|"apply"|"verify";
type FactorRow={actor:string;version:string;box:string};
const sources=[
  {select:"select actor,version,secret_box box from account_mfa where ($1::uuid is null or actor>$1) order by actor limit 100",
   update:"update account_mfa set secret_box=$4 where actor=$1 and version=$2 and secret_box=$3"},
  {select:"select actor,pending_version version,pending_box box from security_recovery_grants where pending_box is not null and ($1::uuid is null or actor>$1) order by actor limit 100",
   update:"update security_recovery_grants set pending_box=$4 where actor=$1 and pending_version=$2 and pending_box=$3"},
] as const;
export async function rotateFactors(db:Client,crypto:Crypto,mode:Mode,target:number){
  if(crypto.mode==="legacy"||!Number.isSafeInteger(target)||target<1||target>999999999)throw Error("Invalid rotation configuration");
  const report={mode,minimumVersion:target,scanned:0,belowMinimum:0,updated:0,conflicts:0,unreadable:0,versions:{} as Record<string,number>};
  for(const source of sources){
    let cursor:string|null=null;
    for(;;){
      // Keyset paging, no network call while holding row locks. Compare-and-swap
      // on version AND prior ciphertext protects a concurrent recovery/enroll.
      const page:FactorRow[]=(await db.query<FactorRow>(source.select,[cursor])).rows;
      if(!page.length)break;
      cursor=page[page.length-1].actor;
      for(const row of page){
        report.scanned++;
        try{
          const v=factorKeyVersion(row.box);
          report.versions[String(v)]=(report.versions[String(v)]||0)+1;
          if(v<target)report.belowMinimum++;
          if(mode==="verify"){await crypto.open(row.box,row.actor,row.version);continue}
          if(mode!=="apply"||v>=target)continue;
          const next=await crypto.rewrap(row.box,row.actor,row.version,target);
          const updated=await db.query(source.update,[row.actor,row.version,row.box,next]);
          if(updated.rowCount===1)report.updated++;else report.conflicts++;
        }catch{
          // Fail the run rather than silently skipping corrupt records. No
          // ciphertext, ID, plaintext, error payload or credential in stdout.
          report.unreadable++;
        }
      }
    }
  }
  const ready=report.unreadable===0&&report.conflicts===0&&
    (mode==="apply"?report.updated===report.belowMinimum:report.belowMinimum===0);
  return {...report,ready};
}
