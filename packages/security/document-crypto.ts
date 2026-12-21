// Independent versioned keys for CNH encryption, blind indexes and attachment
// link MACs. File mounts are supplied by a separately administered secret store.
import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {openSync,closeSync,fstatSync,readFileSync} from "node:fs";

type Env=Partial<NodeJS.ProcessEnv>;
type Scope={tenant:string;branch:string;id:string};
type LinkScope={tenant:string;branch:string;session:string;order:string;photo:string;until:number};
type Mode="legacy"|"transition"|"strict";
const unavailable=()=>Error("Document cryptography unavailable");
const kidPattern=/^[a-z0-9][a-z0-9_-]{0,31}$/;
const keyPattern=/^[a-f0-9]{64}$/;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const cnhPattern=/^\d{11}$/;
const hex=(b:Buffer)=>b.toString("hex");
const equal=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function decode64(s:string,n:number){
  const b=Buffer.from(s,"base64url");
  if(b.length!==n||b.toString("base64url")!==s)throw unavailable();
  return b;
}
type Ring={active:string;keys:Map<string,Buffer>};
function ring(file:string|undefined):Ring{
  if(!file?.startsWith("/"))throw unavailable();
  const fd=openSync(file,"r");
  try{
    const st=fstatSync(fd);
    if(!st.isFile()||st.size<=0||st.size>8192||(st.mode&0o077)!==0)throw unavailable();
    const raw:unknown=JSON.parse(readFileSync(fd,"utf8"));
    if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).sort().join(",")!=="active,keys")throw unavailable();
    const v=raw as {active:unknown;keys:unknown};
    if(typeof v.active!=="string"||!kidPattern.test(v.active)||!v.keys||typeof v.keys!=="object"||Array.isArray(v.keys))throw unavailable();
    const entries=Object.entries(v.keys);
    if(!entries.length||entries.length>8||entries.some(([id,key])=>id==="legacy"||!kidPattern.test(id)||typeof key!=="string"||!keyPattern.test(key)))throw unavailable();
    const keys=new Map(entries.map(([id,key])=>[id,Buffer.from(key as string,"hex")]));
    if(!keys.has(v.active))throw unavailable();
    return {active:v.active,keys};
  }finally{closeSync(fd)}
}
function checkedScope(s:Scope){
  if(![s.tenant,s.branch,s.id].every(v=>uuidPattern.test(v)))throw unavailable();
  return [s.tenant,s.branch,s.id];
}
function checkedValue(value:string){
  if(!cnhPattern.test(value))throw unavailable();
  return value;
}
function mac(key:Buffer|string,data:string){return createHmac("sha256",key).update(data).digest("hex")}
const domain=(...values:(string|number)[])=>JSON.stringify(values);
type ProtectedDocument={license:Buffer;suffix:string;fingerprint:string};
const fingerprintPattern=/^v2\.([a-z0-9][a-z0-9_-]{0,31})\.([a-f0-9]{64})$/;
export function documentVersion(license:Buffer){
  if(license.length===39)return "legacy";
  const fields=license.toString("utf8").split(".");
  if(fields.length!==5||fields[0]!=="v2"||!kidPattern.test(fields[1]))throw unavailable();
  // Canonical ASCII only, not lossy replacement of invalid UTF-8.
  if(!Buffer.from(fields.join(".")).equals(license))throw unavailable();
  decode64(fields[2],12);decode64(fields[3],11);decode64(fields[4],16);
  return fields[1];
}
export function createDocumentCrypto(env:Env=process.env,purpose:"api"|"cnh-maintenance"="api"){
  try{
    const mode=(env.SYSWORK_DOCUMENT_CRYPTO_MODE||"legacy") as Mode;
    if(!["legacy","transition","strict"].includes(mode))throw unavailable();
    const legacy=env.PHOTO_SIGNING_KEY||"";
    const files=[env.SYSWORK_PHOTO_KEYS_FILE,env.SYSWORK_CNH_ENCRYPTION_KEYS_FILE,env.SYSWORK_CNH_INDEX_KEYS_FILE];
    const deployment=env.SYSWORK_DOCUMENT_DEPLOYMENT_ID||"";
    if(mode==="legacy"&&(files.some(Boolean)||deployment)||mode==="strict"&&legacy||
      mode!=="strict"&&!keyPattern.test(legacy))throw unavailable();
    if(mode!=="legacy"&&!kidPattern.test(deployment))throw unavailable();
    if(purpose==="cnh-maintenance"&&files[0])throw unavailable();
    const [photo,encryption,index]=mode==="legacy"?[undefined,undefined,undefined]:[purpose==="api"?ring(files[0]):undefined,ring(files[1]),ring(files[2])];
    // No reused material across purposes, versions, or the legacy key.
    const values=[...(legacy?[legacy]:[]),...[photo,encryption,index].flatMap(r=>r?[...r.keys.values()].map(hex):[])];
    if(new Set(values).size!==values.length)throw unavailable();
    const legacyKey=(purpose:string,branch:string)=>createHmac("sha256",legacy).update(purpose+branch).digest();
    const oldFingerprint=(value:string,s:Scope)=>mac(legacyKey("index",s.branch),value);
    const newFingerprint=(value:string,s:Scope,id:string)=>"v2."+id+"."+mac(index!.keys.get(id)!,domain("syswork:cnh:index:v2",deployment,s.tenant,s.branch,id,value));
    function fingerprints(value:string,s:Scope){
      checkedValue(value);checkedScope(s);
      return [...(mode!=="strict"?[oldFingerprint(value,s)]:[]),...(index?[...index.keys.keys()].map(id=>newFingerprint(value,s,id)):[])];
    }
    function acceptsFingerprint(f:string){
      if(mode!=="strict"&&keyPattern.test(f))return true;
      const m=fingerprintPattern.exec(f);
      return Boolean(m&&index?.keys.has(m[1]));
    }
    function seal(value:string,s:Scope):ProtectedDocument{
      checkedValue(value);checkedScope(s);
      const iv=randomBytes(12);
      const id=encryption?.active;
      const cipher=createCipheriv("aes-256-gcm",encryption?encryption.keys.get(id!)!:legacyKey("cnh",s.branch),iv);
      if(id)cipher.setAAD(Buffer.from(domain("syswork:cnh:box:v2",deployment,...checkedScope(s),id)));
      const body=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]),tag=cipher.getAuthTag();
      const license=id?Buffer.from(["v2",id,iv.toString("base64url"),body.toString("base64url"),tag.toString("base64url")].join(".")):
        Buffer.concat([iv,body,tag]);
      return {license,suffix:value.slice(-4),fingerprint:index?newFingerprint(value,s,index.active):oldFingerprint(value,s)};
    }
    function open(row:ProtectedDocument,s:Scope){
      checkedScope(s);
      const v=documentVersion(row.license);
      let iv:Buffer,body:Buffer,tag:Buffer,key:Buffer;
      if(v==="legacy"){
        if(mode==="strict")throw unavailable();
        iv=row.license.subarray(0,12);body=row.license.subarray(12,23);tag=row.license.subarray(23);
        key=legacyKey("cnh",s.branch);
      }else{
        if(!encryption?.keys.has(v))throw unavailable();
        const [, , i,b,t]=row.license.toString("utf8").split(".");
        iv=decode64(i,12);body=decode64(b,11);tag=decode64(t,16);key=encryption.keys.get(v)!;
      }
      const decipher=createDecipheriv("aes-256-gcm",key,iv);
      if(v!=="legacy")decipher.setAAD(Buffer.from(domain("syswork:cnh:box:v2",deployment,...checkedScope(s),v)));
      decipher.setAuthTag(tag);
      const value=checkedValue(Buffer.concat([decipher.update(body),decipher.final()]).toString("utf8"));
      // Confirm the ciphertext agrees with the correct blind index and suffix.
      // Legacy rows are branch-bound, v2 rows are tenant/branch/driver-bound.
      const m=fingerprintPattern.exec(row.fingerprint);
      const expected=v==="legacy"?oldFingerprint(value,s):m&&index?.keys.has(m[1])?newFingerprint(value,s,m[1]):"";
      if(!expected||!equal(row.fingerprint,expected)||row.suffix!==value.slice(-4))throw unavailable();
      return value;
    }
    const linkData=(s:LinkScope,id:string)=>{
      if(![s.tenant,s.branch,s.order,s.photo].every(v=>uuidPattern.test(v))||!keyPattern.test(s.session)||!Number.isSafeInteger(s.until))throw unavailable();
      return domain("syswork:photo:link:v2",deployment,id,s.tenant,s.branch,s.session,s.order,s.photo,s.until);
    };
    const legacySig=(s:LinkScope)=>mac(legacy,s.session+"/"+s.photo+"/"+s.until);
    const signLink=(s:LinkScope)=>{if(purpose!=="api")throw unavailable();return photo?"v2."+photo.active+"."+mac(photo.keys.get(photo.active)!,linkData(s,photo.active)):legacySig(s)};
    function verifyLink(s:LinkScope,sig:string,now=Date.now()){
      if(purpose!=="api")throw unavailable();
      if(!Number.isSafeInteger(s.until)||s.until<now||s.until>now+65000)return false;
      if(keyPattern.test(sig))return mode!=="strict"&&equal(sig,legacySig(s));
      const m=fingerprintPattern.exec(sig);
      return Boolean(m&&photo?.keys.has(m[1])&&equal(m[2],mac(photo.keys.get(m[1])!,linkData(s,m[1]))));
    }
    const current=(row:ProtectedDocument)=>Boolean(encryption&&index&&documentVersion(row.license)===encryption.active&&row.fingerprint.startsWith("v2."+index.active+"."));
    return {mode,seal,open,fingerprints,acceptsFingerprint,current,signLink,verifyLink};
  }catch{throw unavailable()}
}
