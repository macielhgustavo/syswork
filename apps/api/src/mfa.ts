import { randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import { Fault } from "./security";
import { createFactorCrypto } from "../../../packages/security/mfa-crypto";

const unavailable=()=>new Fault(503,"MFA_CONFIG","Autenticação adicional temporariamente indisponível.");
export function mfaConfigured(){
  try{return createFactorCrypto().configured}catch{return false}
}
export async function requireMfaCrypto(){
  try{await createFactorCrypto().readiness()}catch{throw unavailable()}
}
export async function sealFactor(secret:string,actor:string,version:string):Promise<string>{
  try{return await createFactorCrypto().seal(secret,actor,version)}catch{throw unavailable()}
}
export async function openFactor(box:string,actor:string,version:string):Promise<string>{
  try{return await createFactorCrypto().open(box,actor,version)}catch{throw unavailable()}
}
export const newFactor = () => new Secret({size:20}).base32;
export function acceptedStep(secret:string, token:string, timestamp=Date.now()): number|null {
  if(!/^\d{6}$/.test(token)) return null;
  const totp=new TOTP({secret:Secret.fromBase32(secret),algorithm:"SHA1",digits:6,period:30});
  const delta=totp.validate({token,window:1,timestamp});
  return delta===null?null: Math.floor(timestamp/30000)+delta;
}
export const newRecoveryCodes = () => Array.from({length:8},()=>randomBytes(16).toString("hex"));
