// MFA encryption backend. Legacy AES-GCM is read-only during a Transit cutover.
// Keys for new factors never enter the app when Transit mode is enabled.
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from "node:crypto";
import {openSync,closeSync,fstatSync,readFileSync} from "node:fs";
import {request} from "node:https";

type Env=Partial<NodeJS.ProcessEnv>;
type Mode="legacy"|"transit-transition"|"transit";
const unavailable=()=>Error("MFA cryptographic service unavailable");
const keyPattern=/^[a-f0-9]{64}$/i;
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const secretPattern=/^[A-Z2-7]{32}$/;
function b64(s:string,encoding:"base64"|"base64url"){
  const b=Buffer.from(s,encoding);
  if(!b.length||b.toString(encoding)!==s)throw unavailable();
  return b;
}
function legacyParts(box:string){
  const [v,i,t,b,...extra]=box.split(".");
  if(v!=="v1"||!i||!t||!b||extra.length)throw unavailable();
  const iv=b64(i,"base64url"),tag=b64(t,"base64url"),body=b64(b,"base64url");
  if(iv.length!==12||tag.length!==16||body.length!==32)throw unavailable();
  return {iv,tag,body};
}
export function factorKeyVersion(box:string):number{
  if(box.length>512)throw unavailable();
  if(box.startsWith("v1.")){legacyParts(box);return 0}
  const m=/^v2\.vault:v([1-9][0-9]{0,8}):([A-Za-z0-9+/]+={0,2})$/.exec(box);
  if(!m||b64(m[2],"base64").length!==60)throw unavailable();
  return Number(m[1]);
}
function context(actor:string,version:string){
  if(!uuidPattern.test(actor)||!uuidPattern.test(version))throw unavailable();
  return [actor,version];
}
function plaintext(s:string){
  if(!secretPattern.test(s))throw unavailable();
  return s;
}
function legacyKey(raw:string|undefined){
  if(!raw||!keyPattern.test(raw))throw unavailable();
  return Buffer.from(raw,"hex");
}
function legacyAad(actor:string,version:string){
  return Buffer.from("syswork:mfa:v1:"+context(actor,version).join(":"));
}
// Read the Vault Agent's rotated token at request time, without logging it.
// Use a private regular file, including when the mount is a symlink.
function privateToken(path:string){
  const fd=openSync(path,"r");
  try{
    const st=fstatSync(fd);
    if(!st.isFile()||st.size<1||st.size>4096||(st.mode&0o077)!==0)throw unavailable();
    const token=readFileSync(fd,"utf8").trim();
    if(!/^[!-~]{1,2048}$/.test(token))throw unavailable();
    return token;
  }finally{closeSync(fd)}
}
type TransitConfig={origin:URL;deployment:string;key:string;tokenFile:string;ca?:Buffer};
function transitConfig(env:Env):TransitConfig{
  const origin=new URL(env.SYSWORK_MFA_VAULT_URL||"");
  const deployment=env.SYSWORK_MFA_DEPLOYMENT_ID||"",key=env.SYSWORK_MFA_VAULT_KEY||"";
  const tokenFile=env.SYSWORK_MFA_VAULT_TOKEN_FILE||"";
  if(origin.protocol!=="https:"||origin.pathname!=="/"||origin.username||origin.password||origin.search||origin.hash||
    !idPattern.test(deployment)||!idPattern.test(key)||!tokenFile.startsWith("/")||
    env.NODE_TLS_REJECT_UNAUTHORIZED==="0")throw unavailable();
  const ca=env.SYSWORK_MFA_VAULT_CA_FILE?readFileSync(env.SYSWORK_MFA_VAULT_CA_FILE):undefined;
  privateToken(tokenFile); // validate mount without retaining credentials
  return {origin,deployment,key,tokenFile,ca};
}
type Operation="encrypt"|"decrypt"|"rewrap";
type TransitTransport=(op:Operation,payload:Record<string,string>)=>Promise<unknown>;
function httpsTransport(c:TransitConfig):TransitTransport{
  return (op,payload)=>new Promise((resolve,reject)=>{
    const body=JSON.stringify(payload);
    // No redirect, no insecure transport, no URL or header from request data.
    const req=request(new URL("/v1/transit/"+op+"/"+c.key,c.origin),{
      method:"POST",minVersion:"TLSv1.2",rejectUnauthorized:true,ca:c.ca,
      signal:AbortSignal.timeout(3000),headers:{
        "Content-Type":"application/json","Content-Length":Buffer.byteLength(body),
        "X-Vault-Token":privateToken(c.tokenFile),
      },
    },res=>{
      if(res.statusCode!==200){res.destroy();reject(unavailable());return}
      const chunks:Buffer[]=[];let bytes=0;
      res.on("data",(chunk:Buffer)=>{
        bytes+=chunk.length;
        if(bytes>8192){res.destroy();reject(unavailable());return}
        chunks.push(chunk);
      });
      res.on("error",()=>reject(unavailable()));
      res.on("aborted",()=>reject(unavailable()));
      res.on("end",()=>{
        try{resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))}
        catch{reject(unavailable())}
      });
    });
    req.on("error",()=>reject(unavailable()));
    req.end(body);
  });
}
function data(value:unknown,field:"ciphertext"|"plaintext"){
  const v=(value as {data?:Record<string,unknown>}|null)?.data?.[field];
  if(typeof v!=="string"||v.length>512)throw unavailable();
  return v;
}
export function createFactorCrypto(env:Env=process.env){
  try{
    const mode=(env.SYSWORK_MFA_CRYPTO_MODE||"legacy") as Mode;
    if(!["legacy","transit-transition","transit"].includes(mode))throw unavailable();
    const vaultSettings=[env.SYSWORK_MFA_VAULT_URL,env.SYSWORK_MFA_VAULT_KEY,
      env.SYSWORK_MFA_VAULT_TOKEN_FILE,env.SYSWORK_MFA_VAULT_CA_FILE,env.SYSWORK_MFA_DEPLOYMENT_ID];
    if(mode==="legacy"&&(vaultSettings.some(Boolean)||Boolean(env.SYSWORK_MFA_KEY&&!keyPattern.test(env.SYSWORK_MFA_KEY)))||mode==="transit"&&env.SYSWORK_MFA_KEY||
      mode==="transit-transition"&&!keyPattern.test(env.SYSWORK_MFA_KEY||""))throw unavailable();
    const c=mode==="legacy"?undefined:transitConfig(env);
    const send=c?httpsTransport(c):undefined;
    const legacy=env.SYSWORK_MFA_KEY;
    const configured=Boolean(c||keyPattern.test(legacy||""));
    const bound=(actor:string,version:string)=>Buffer.from(JSON.stringify(
      ["syswork:mfa:transit:v2",c!.deployment,c!.key,...context(actor,version)]
    )).toString("base64");
    const seal=async(secret:string,actor:string,version:string)=>{
      plaintext(secret);
      if(send){
        const box="v2."+data(await send("encrypt",{plaintext:Buffer.from(secret).toString("base64"),context:bound(actor,version)}),"ciphertext");
        if(factorKeyVersion(box)<1)throw unavailable();
        return box;
      }
      const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",legacyKey(legacy),iv);
      cipher.setAAD(legacyAad(actor,version));
      const body=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
      return ["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),body.toString("base64url")].join(".");
    };
    const open=async(box:string,actor:string,version:string)=>{
      const v=factorKeyVersion(box);
      if(v===0){
        if(mode==="transit")throw unavailable();
        const {iv,tag,body}=legacyParts(box);
        const decipher=createDecipheriv("aes-256-gcm",legacyKey(legacy),iv);
        decipher.setAAD(legacyAad(actor,version));decipher.setAuthTag(tag);
        return plaintext(Buffer.concat([decipher.update(body),decipher.final()]).toString("utf8"));
      }
      if(!send)throw unavailable();
      return plaintext(b64(data(await send("decrypt",{ciphertext:box.slice(3),context:bound(actor,version)}),"plaintext"),"base64").toString("utf8"));
    };
    const rewrap=async(box:string,actor:string,version:string,minVersion:number)=>{
      if(!send||!Number.isSafeInteger(minVersion)||minVersion<1)throw unavailable();
      const old=factorKeyVersion(box);
      if(old>=minVersion)return box;
      const next=old===0?await seal(await open(box,actor,version),actor,version):
        "v2."+data(await send("rewrap",{ciphertext:box.slice(3),context:bound(actor,version)}),"ciphertext");
      if(factorKeyVersion(next)<minVersion)throw unavailable();
      return next;
    };
    return {mode,configured,seal,open,rewrap,
      async readiness(){
        if(!send)return;
        const actor=randomUUID(),version=randomUUID(),secret="A".repeat(32);
        const box=await seal(secret,actor,version);
        if(await open(box,actor,version)!==secret)throw unavailable();
        // Check the selected Transit key is context-derived, not a generic key
        // accepting ciphertext from a different actor/enrollment.
        let refused=false;
        try{await open(box,randomUUID(),version)}catch{refused=true}
        if(!refused||await open(box,actor,version)!==secret)throw unavailable();
      },
    };
  }catch{throw unavailable()}
}
