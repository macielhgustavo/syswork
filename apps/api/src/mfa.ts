import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import { Fault } from "./security";

// Dedicated, deployment-specific 256-bit key. Never derive from database/token
// credentials. No demo fallback; an unconfigured deployment cannot enroll.
function encryptionKey(): Buffer {
  const raw = process.env.SYSWORK_MFA_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Fault(503,"MFA_CONFIG","Autenticação adicional temporariamente indisponível.");
  return Buffer.from(raw,"hex");
}
export const mfaConfigured = () => /^[a-f0-9]{64}$/i.test(process.env.SYSWORK_MFA_KEY || "");
const aad=(actor:string,version:string)=>Buffer.from("syswork:mfa:v1:"+actor+":"+version);
export function sealFactor(secret:string,actor:string,version:string): string {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",encryptionKey(),iv);
  cipher.setAAD(aad(actor,version));
  const body=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
  return ["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),body.toString("base64url")].join(".");
}
export function openFactor(box:string,actor:string,version:string): string {
  try {
    const [v,i,t,b,...extra]=box.split(".");
    if(v!=="v1"||extra.length||!i||!t||!b) throw Error("envelope");
    const iv=Buffer.from(i,"base64url"),tag=Buffer.from(t,"base64url");
    if(iv.length!==12||tag.length!==16) throw Error("envelope");
    const decipher=createDecipheriv("aes-256-gcm",encryptionKey(),iv);
    decipher.setAAD(aad(actor,version)); decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(b,"base64url")),decipher.final()]).toString("utf8");
  } catch {
    throw new Fault(503,"MFA_CONFIG","Autenticação adicional temporariamente indisponível.");
  }
}
export const newFactor = () => new Secret({size:20}).base32;
export function acceptedStep(secret:string, token:string, timestamp=Date.now()): number|null {
  if(!/^\d{6}$/.test(token)) return null;
  const totp=new TOTP({secret:Secret.fromBase32(secret),algorithm:"SHA1",digits:6,period:30});
  const delta=totp.validate({token,window:1,timestamp});
  return delta===null?null: Math.floor(timestamp/30000)+delta;
}
export const newRecoveryCodes = () => Array.from({length:8},()=>randomBytes(16).toString("hex"));
