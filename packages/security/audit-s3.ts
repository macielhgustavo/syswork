// AWS CLI v2 adapter: external runner only, with its own short-lived identity.
// An immutable object version is not enough: reject extra versions and delete
// markers and perform a version-specific retention check and byte readback.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,readFile,writeFile,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import type {AuditStore} from "./audit-chain";
type Command=(args:string[])=>Promise<any>;
const execute=promisify(execFile);
const limit=2*1024*1024;
const invalid=()=>Error("External audit archive unavailable or invalid");
export type S3AuditConfig={bucket:string;region:string;owner:string;prefix:string;deployment:string;retentionDays:number};
export function s3AuditStore(config:S3AuditConfig,override?:Command):AuditStore{
  const {bucket,region,owner,prefix,deployment,retentionDays}=config;
  if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||!/^([a-z]{2})-[a-z]+-[1-9]$/.test(region)||
    !/^\d{12}$/.test(owner)||!/^([a-z0-9_-]+\/)*[a-z0-9_-]+$/.test(prefix)||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(deployment)||
    !Number.isInteger(retentionDays)||retentionDays<1||retentionDays>3650)throw invalid();
  const root=prefix+"/"+deployment+"/";
  const call:Command=override??(async args=>{
    // Ignore configurable S3 endpoint overrides; TLS is never disabled.
    const {stdout}=await execute("aws",["--region",region,"--endpoint-url","https://s3."+region+".amazonaws.com","--no-cli-pager","--output","json",
      "--cli-connect-timeout","5","--cli-read-timeout","15","s3api",...args],{timeout:30000,maxBuffer:8*1024*1024,windowsHide:true,env:{...process.env,AWS_PAGER:"",AWS_MAX_ATTEMPTS:"2"}});
    return JSON.parse(stdout||"{}");
  });
  const common=["--bucket",bucket,"--expected-bucket-owner",owner];
  const key=(seq:number)=>root+String(seq).padStart(12,"0")+".json";
  let versions=new Map<number,string>();
  async function inventory(){
    const listing=await call(["list-object-versions",...common,"--prefix",root]);
    if(listing.IsTruncated||listing.NextToken||listing.NextKeyMarker||listing.NextVersionIdMarker||listing.DeleteMarkers?.length)throw invalid();
    if(listing.Versions!==undefined&&!Array.isArray(listing.Versions))throw invalid();
    const next=new Map<number,string>();
    for(const v of listing.Versions??[]){
      const suffix=typeof v.Key==="string"&&v.Key.startsWith(root)?v.Key.slice(root.length):"";
      const seq=Number(suffix.slice(0,12));
      if(!/^\d{12}\.json$/.test(suffix)||seq<1||next.has(seq)||v.IsLatest!==true||typeof v.VersionId!=="string"||!v.VersionId||v.VersionId==="null"||!Number.isInteger(v.Size)||v.Size<1||v.Size>limit)throw invalid();
      next.set(seq,v.VersionId);
    }
    if(next.size>100000)throw invalid();
    versions=next;
    return [...next.keys()].sort((a,b)=>a-b);
  }
  async function retention(seq:number,version:string,minimum=Date.now()){
    const result=await call(["get-object-retention",...common,"--key",key(seq),"--version-id",version]);
    const r=result.Retention;
    if(r?.Mode!=="COMPLIANCE"||!Number.isFinite(Date.parse(r.RetainUntilDate))||Date.parse(r.RetainUntilDate)<minimum)throw invalid();
  }
  async function readVersion(seq:number,version:string){
    const dir=await mkdtemp(join(tmpdir(),"syswork-audit-read-")),file=join(dir,"record.json");
    try{
      await retention(seq,version);
      const response=await call(["get-object",...common,"--key",key(seq),"--version-id",version,"--checksum-mode","ENABLED",file]);
      if(response.VersionId!==version||(await stat(file)).size>limit)throw invalid();
      const body=await readFile(file);
      if(response.ChecksumSHA256!==createHash("sha256").update(body).digest("base64"))throw invalid();
      return {raw:JSON.parse(body.toString("utf8")),body};
    }finally{await rm(dir,{recursive:true,force:true})}
  }
  return {
    inventory,
    async read(seq){
      const version=versions.get(seq);if(!version)throw invalid();
      return (await readVersion(seq,version)).raw;
    },
    async append(seq,record){
      if(seq!==record.sequence||versions.has(seq))throw invalid();
      const body=Buffer.from(JSON.stringify(record),"utf8");if(body.length>limit)throw invalid();
      const until=new Date(Date.now()+retentionDays*86400000).toISOString();
      const dir=await mkdtemp(join(tmpdir(),"syswork-audit-write-")),file=join(dir,"record.json");
      try{
        await writeFile(file,body,{mode:0o600});
        const checksum=createHash("sha256").update(body).digest("base64");
        const result=await call(["put-object",...common,"--key",key(seq),"--if-none-match","*","--object-lock-mode","COMPLIANCE",
          "--object-lock-retain-until-date",until,"--checksum-algorithm","SHA256","--checksum-sha256",checksum,"--content-type","application/json","--body",file]);
        if(typeof result.VersionId!=="string"||!result.VersionId||result.VersionId==="null"||result.ChecksumSHA256!==checksum)throw invalid();
        await retention(seq,result.VersionId,Date.parse(until)-1000);
        const confirmed=await readVersion(seq,result.VersionId);
        if(!confirmed.body.equals(body))throw invalid();
      }finally{await rm(dir,{recursive:true,force:true})}
    }
  };
}
