import type {Client} from "pg";
import {createDocumentCrypto,documentVersion} from "./document-crypto";
type Crypto=ReturnType<typeof createDocumentCrypto>;
type Mode="plan"|"apply"|"verify";
type Row={id:string;tenant:string;branch:string;license:Buffer;suffix:string;fingerprint:string;version:number};
const columns="id,tenant,branch,license,suffix,fingerprint,version";
const tombstone=(r:Row)=>r.license.length===0&&r.suffix===""&&r.fingerprint==="anon:"+r.id;
export async function rotateCnh(db:Client,crypto:Crypto,mode:Mode){
  if(crypto.mode==="legacy")throw Error("Separated keys required");
  const report={mode,scanned:0,anonymized:0,old:0,updated:0,conflicts:0,unreadable:0,versions:{} as Record<string,number>};
  let cursor:string|null=null;
  for(;;){
    const page:Row[]=(await db.query<Row>("select "+columns+" from fleet_drivers where ($1::uuid is null or id>$1) order by id limit 100",[cursor])).rows;
    if(!page.length)break;
    cursor=page[page.length-1].id;
    for(const row of page){
      report.scanned++;
      if(tombstone(row)){report.anonymized++;continue}
      try{
        const v=documentVersion(row.license);
        report.versions[v]=(report.versions[v]||0)+1;
        if(!crypto.acceptsFingerprint(row.fingerprint))throw Error("Unknown index key");
        const active=crypto.current(row);
        if(!active)report.old++;
        if(mode==="plan")continue;
        // Verify even active envelopes. Never treat a syntactically valid
        // ciphertext as evidence that the correct key or context is present.
        const value=crypto.open(row,row);
        const candidates=crypto.fingerprints(value,row);
        const duplicate=async()=>{
          const branch=(await db.query<{id:string;fingerprint:string}>("select id,fingerprint from fleet_drivers where tenant=$1 and branch=$2",[row.tenant,row.branch])).rows;
          if(branch.some(r=>r.id!==row.id&&r.fingerprint!=="anon:"+r.id&&!crypto.acceptsFingerprint(r.fingerprint)))throw Error("Unreconciled index in branch");
          return branch.some(r=>r.id!==row.id&&candidates.includes(r.fingerprint));
        };
        if(mode==="verify"){if(await duplicate())report.conflicts++;continue}
        if(active)continue;
        const next=crypto.seal(value,row);
        await db.query("begin");
        try{
          await db.query("select pg_advisory_xact_lock(hashtextextended($1,2))",["cnh/"+row.tenant+"/"+row.branch]);
          if(await duplicate()){report.conflicts++;await db.query("rollback");continue}
          const result=await db.query("update fleet_drivers set license=$6,fingerprint=$7 where id=$1 and version=$2 and license=$3 and fingerprint=$4 and suffix=$5",
            [row.id,row.version,row.license,row.fingerprint,row.suffix,next.license,next.fingerprint]);
          await db.query("commit");
          if(result.rowCount===1)report.updated++;else report.conflicts++;
        }catch(e){await db.query("rollback");throw e}
      }catch{report.unreadable++}
    }
  }
  return {...report,ready:report.conflicts===0&&report.unreadable===0&&(mode==="apply"?report.updated===report.old:report.old===0)};
}
